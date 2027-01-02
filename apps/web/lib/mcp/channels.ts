import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { findWorkspace, type ApiKeyRow } from "@kit/database";

import { listConnections, listIdeas, setIdeaStatus } from "@kit/database";

import { ProfileInput, ROLES, channelPlanBySlug, loadChannelPlan, planSummary, resolveCompetitors, tagVideo, updateChannelProfile } from "@/lib/crm/channel-plan";
import { scanCompetitors, translateApply, translateDraft } from "@/lib/crm/youtube-analytics";
import { loadPinterestOverview } from "@/lib/crm/pinterest-overview";
import { setIconFromUrl } from "@/lib/crm/workspace-icon";
import { EngineError, enginesOf, engineStatus, runPaletteEngine, saveEngine } from "@/lib/pins/engine";
import { KeyError, removeServiceKey, saveServiceKey, SERVICES, serviceKeysOf, testServiceKey } from "@/lib/keys/vault";
import { addComposioBoard, listComposioPinterest, refreshComposioBoards, useComposioFor } from "@/lib/crm/pinterest-composio";
import { ComposioError } from "@/lib/outreach/composio";
import { parseNiches } from "@/lib/crm/channel-growth";
import { CrmError } from "@/lib/crm/service";
import { nextSlotFor, probeYoutubeUpload, publishItemToYoutube, rescheduleYoutube } from "@/lib/crm/youtube-publish";
import { probeFacebookReel, publishItemToFacebook } from "@/lib/crm/facebook-publish";
import { signMediaLink } from "@/lib/storage/media-link";
import { productionSummary } from "@/lib/crm/production-summary";
import { findWorkItem } from "@kit/database";
import { speechToText, STT_MODELS } from "@/lib/crm/speech";

/** YouTube channel plans over MCP: profile, micro-niche tags, the weekly verdict. */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): Text => ({ content: [{ type: "text", text: body }], ...(isError ? { isError: true } : {}) });
const guard = (key: ApiKeyRow, scope: "crm:read" | "crm:write") => (key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope.`, true));
async function run(fn: () => Promise<Text>): Promise<Text> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError || err instanceof EngineError || err instanceof ComposioError || err instanceof KeyError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

export function registerChannelTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;
  const ws = async (ref: string) => {
    const w = await findWorkspace(userId, ref);
    if (!w) throw new CrmError(`No workspace "${ref}".`);
    return w;
  };

  const psS = z.object({ workspace: z.string().trim().describe("Channel workspace slug, name or id.") });
  server.registerTool(
    "production_summary",
    {
      title: "A channel's production line in numbers",
      description:
        "The Production tab as JSON: posting plan, this week and month done/target (scheduled or live), videos waiting for the owner (and the oldest wait in days), being made, failed, queued, next upload, scheduled in the next 3 days, YouTube videos past their time but not public, and open alerts.",
      inputSchema: psS,
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const w = await findWorkspace(userId, psS.parse(args).workspace);
        if (!w) return text("No such workspace.", true);
        return text(JSON.stringify(await productionSummary(userId, w)));
      }),
  );

  const gS = z.object({ workspace: z.string().trim().describe("Channel workspace slug, name or id.") });
  server.registerTool(
    "channel_plan_get",
    {
      title: "Channel plan and growth",
      description:
        "A YouTube channel workspace's plan (role, audience, promise, micro-niches, paired Facebook Pages, phone ledger) and the micro-niche verdict: per niche and format, videos judged, median 7-day views (lifetime for videos older than the tracking), ratio to the channel median, and grow / keep / test_more / drop.",
      inputSchema: gS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const p = await channelPlanBySlug(userId, gS.parse(args).workspace);
        const label = (k: string | null) => (k ? (p.profile?.microNiches.find((n) => n.key === k)?.label ?? k) : "untagged");
        return text(planSummary(p, label));
      }),
  );

  const sS = ProfileInput.extend({
    workspace: z.string().trim().describe("Channel workspace slug, name or id."),
    role: z.enum(ROLES).optional().describe("core = a channel you grow; lab = testing a new audience; paused."),
    microNichesText: z.string().trim().max(2000).optional().describe("Alternative to microNiches: labels separated by commas or new lines (keys are made from the labels). Replaces the list."),
    competitorsText: z.string().trim().max(3000).optional().describe("Competitor channels to watch for outliers: @handles, links or UC ids, separated by commas or new lines (max 15). Replaces the list."),
    phoneLabel: z.string().trim().max(60).nullable().optional().describe("Operator or name and the last digits, e.g. 'GP …4521'. A full number is masked before it is stored."),
    phoneVerifiedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().describe("Day the channel was phone-verified, YYYY-MM-DD."),
  });
  server.registerTool(
    "channel_plan_set",
    {
      title: "Update a channel plan",
      description: "Sets fields of a channel's plan; fields left out stay as they are. microNiches (or microNichesText) replaces the micro-niche list. Phone labels are always masked.",
      inputSchema: sS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, microNichesText, competitorsText, ...rest } = sS.parse(args);
        const w = await ws(workspace);
        const comps = competitorsText !== undefined ? await resolveCompetitors(userId, competitorsText.split(/[\n,]+/)) : null;
        const input = { ...rest, ...(microNichesText !== undefined ? { microNiches: parseNiches(microNichesText) } : {}), ...(comps ? { competitors: comps.ok } : {}) };
        const row = await updateChannelProfile(userId, w, input, "mcp");
        return text(
          `Saved. ${w.name}: ${row.role}, ${row.microNiches.length} micro-niche(s), ${row.competitors.length} competitor(s)${row.phoneLabel ? `, phone ${row.phoneLabel}${row.phoneVerifiedOn ? ` (${row.phoneVerifiedOn})` : ""}` : ""}.${comps?.failed.length ? ` Not found: ${comps.failed.join(", ")}.` : ""}`,
        );
      }),
  );

  const vS = z.object({ workspace: z.string().trim(), limit: z.number().int().min(1).max(200).default(50) });
  server.registerTool(
    "channel_videos",
    {
      title: "Channel videos with early views",
      description: "Each video of a channel, newest first: format (short/long), micro-niche, views now, views at 48 hours and 7 days (null when published before tracking or too young).",
      inputSchema: vS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = vS.parse(args);
        const p = await loadChannelPlan(userId, await ws(f.workspace));
        if (!p.youtube) return text("This workspace has no YouTube channel connected.");
        if (!p.videos.length) return text("No videos seen yet. They show up after the next channel load (opening Analytics, or the daily job).");
        return text(
          p.videos
            .slice(0, f.limit)
            .map((v) => `- ${v.videoId} [${v.format}] ${v.publishedDay} · ${v.microNiche ?? "untagged"} · views ${v.views} · 48h ${v.views48h ?? "–"} · 7d ${v.views7d ?? "–"}${v.avgViewPct != null ? ` · watched ${v.avgViewPct}%` : ""} · ${v.title}`)
            .join("\n"),
        );
      }),
  );

  const tS = z.object({ workspace: z.string().trim(), videoId: z.string().trim().regex(/^[A-Za-z0-9_-]{11}$/), microNiche: z.string().trim().max(40).nullable().describe("A key from the plan's micro-niches, or null to clear.") });
  server.registerTool(
    "channel_video_tag",
    { title: "Tag a video's micro-niche", description: "Sets which micro-niche a video belongs to (a key from the channel plan). The AI's own guesses never overwrite this.", inputSchema: tS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = tS.parse(args);
        await tagVideo(userId, await ws(f.workspace), f.videoId, f.microNiche, "mcp");
        return text(f.microNiche ? `Tagged ${f.videoId} as ${f.microNiche}.` : `Cleared the tag of ${f.videoId}.`);
      }),
  );

  const iS = z.object({ workspace: z.string().trim(), status: z.array(z.enum(["new", "saved", "used", "dismissed"])).optional().describe("Default: new and saved."), scan: z.boolean().default(false).describe("Scan the competitors now first (about 3 quota units each).") });
  server.registerTool(
    "channel_ideas",
    {
      title: "Topic ideas from competitors",
      description: "Competitor videos that did at least 3x that competitor's usual views (last 120 days), as topic ideas for this channel. Found daily for the competitors in the channel plan.",
      inputSchema: iS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = iS.parse(args);
        const w = await ws(f.workspace);
        let head = "";
        if (f.scan) {
          const r = await scanCompetitors(userId, w);
          head = `Scanned ${r.scanned} competitor(s): ${r.newIdeas} new idea(s).${r.errors.length ? ` Errors: ${r.errors.join("; ")}` : ""}\n`;
        }
        const rows = await listIdeas(userId, w.id, f.status ?? ["new", "saved"], 100);
        if (!rows.length) return text(`${head}No ideas yet. Add competitors to the plan (channel_plan_set competitorsText), then scan.`);
        return text(head + rows.map((r) => `- ${r.id} [${r.status}] ${r.ratio ?? "–"}x · ${r.format} · ${r.views} views · ${r.channelTitle} · ${r.title} · https://www.youtube.com/watch?v=${r.videoId}`).join("\n"));
      }),
  );

  const isS = z.object({ workspace: z.string().trim(), id: z.string().uuid(), status: z.enum(["new", "saved", "used", "dismissed"]) });
  server.registerTool(
    "channel_idea_set",
    { title: "Save, use or dismiss an idea", description: "Marks a topic idea saved (to make), used (made) or dismissed.", inputSchema: isS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = isS.parse(args);
        const ok = await setIdeaStatus(userId, (await ws(f.workspace)).id, f.id, f.status);
        return ok ? text(`Idea marked ${f.status}.`) : text("No such idea in this workspace.", true);
      }),
  );

  const trS = z.object({
    workspace: z.string().trim(),
    videoId: z.string().trim().regex(/^[A-Za-z0-9_-]{11}$/),
    languages: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(8).describe("Language codes, e.g. ['es','hi','ar']."),
  });
  server.registerTool(
    "channel_translate_draft",
    {
      title: "Draft title translations",
      description: "Drafts translations of one of the channel's videos' title and description with the free AI. Writes nothing; apply with channel_translate_apply after the owner agrees. Needs YouTube Analytics connected for the channel.",
      inputSchema: trS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = trS.parse(args);
        return text(JSON.stringify(await translateDraft(userId, await ws(f.workspace), f.videoId, f.languages), null, 2));
      }),
  );

  const taS = z.object({
    workspace: z.string().trim(),
    videoId: z.string().trim().regex(/^[A-Za-z0-9_-]{11}$/),
    translations: z.record(z.string(), z.object({ title: z.string().trim().min(1).max(100), description: z.string().max(5000).default("") })),
    confirm: z.literal(true).describe("Must be true: this changes the video on YouTube (50 quota units)."),
  });
  server.registerTool(
    "channel_translate_apply",
    {
      title: "Write title translations to YouTube",
      description: "Writes translated titles/descriptions onto the video on YouTube, keeping its own title, description and tags unchanged. Only with the owner's OK for that video.",
      inputSchema: taS,
      annotations: { destructiveHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = taS.parse(args);
        const r = await translateApply(userId, await ws(f.workspace), f.videoId, f.translations, "mcp");
        return text(`Written on ${r.videoId}: ${r.written.join(", ")} (video language ${r.defaultLanguage}).`);
      }),
  );

  const icS = z.object({ workspace: z.string().trim(), imageUrl: z.string().trim().url().describe("Public https link to a PNG/JPG/WebP/GIF/AVIF, at most 2 MB (e.g. a profile picture).") });
  server.registerTool(
    "workspace_icon_from_url",
    { title: "Set a workspace icon from a link", description: "Downloads a public image (https, max 2 MB, checked to be a real image) and makes it the workspace's icon, replacing the old one.", inputSchema: icS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = icS.parse(args);
        const w = await ws(f.workspace);
        const r = await setIconFromUrl(userId, w, f.imageUrl, "mcp");
        return text(`Icon of ${w.name} set (${r.type}, ${Math.round(r.bytes / 1024)} KB).`);
      }),
  );

  const poS = z.object({ workspace: z.string().trim() });
  server.registerTool(
    "pinterest_overview",
    {
      title: "Pinterest account and pins",
      description: "The workspace's Pinterest account (followers, monthly views, pins, boards) and the pins the CRM made for it: scheduled ones with when they go out, then posted and failed ones.",
      inputSchema: poS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const o = await loadPinterestOverview(userId, await ws(poS.parse(args).workspace));
        if (!o.connection) return text("No Pinterest account connected to this workspace.");
        const a = o.account;
        const line = (p: (typeof o.upcoming)[number]) => `- [${p.status}] ${p.at ?? "no time"} · ${p.title}${p.link ? ` → ${p.link}` : ""}${p.pinUrl ? ` (${p.pinUrl})` : ""}${p.error ? ` ERROR: ${p.error}` : ""}`;
        return text(
          [
            `${o.connection.label}${o.connection.sandbox ? " (Trial/sandbox: pins visible only to the owner)" : ""} · board ${o.connection.board ?? "–"}`,
            a ? `@${a.username}: ${a.monthlyViews ?? "–"} monthly views, ${a.followers ?? "–"} followers, ${a.pins ?? "–"} pins, ${a.boards ?? "–"} boards` : `account: ${o.accountError}`,
            `scheduled ${o.counts.scheduled} (${o.counts.next7} in 7 days), posted ${o.counts.published}, failed ${o.counts.failed}`,
            "Coming up:",
            ...(o.upcoming.length ? o.upcoming.map(line) : ["- none"]),
            "Posted:",
            ...(o.done.length ? o.done.map(line) : ["- none"]),
          ].join("\n"),
        );
      }),
  );

  // ─── Pin engine (palette pins) ───
  const pinConn = async (ref: string) => {
    const w = await ws(ref);
    const c = (await listConnections(userId, { workspaceId: w.id })).find((x) => x.provider === "pinterest");
    if (!c) throw new EngineError(`No Pinterest account is connected to ${w.name}.`);
    return c;
  };
  const peS = z.object({
    workspace: z.string().trim(),
    category: z.string().trim().toLowerCase().optional().describe("Category (board) of the engine on this account; default palette. A new name starts a new category with its own board, times and budget."),
    enabled: z.boolean().optional(),
    times: z.array(z.string()).max(6).optional().describe("Wall-clock posting times, e.g. [\"08:30\",\"13:00\",\"20:30\"]."),
    tz: z.string().optional().describe("IANA zone of the times; default America/New_York."),
    daysAhead: z.number().int().min(1).max(14).optional(),
    capUsd: z.number().min(0).max(50).optional().describe("Most the image model may cost a month (UTC)."),
    model: z.string().optional().describe("OpenRouter image model; default google/gemini-nano-banana-2.1."),
    boardName: z.string().trim().min(2).max(50).optional(),
    link: z.string().url().nullable().optional().describe("Destination link on every pin; null for none."),
  });
  server.registerTool(
    "pin_engine_setup",
    { title: "Set up the palette pin engine", description: "Turns the workspace's Pinterest pin engine on or off and sets its times, days ahead, monthly cap, model, board and link. The daily cron then keeps the queue filled.", inputSchema: peS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = peS.parse(args);
        const { workspace, category = "palette", ...patch } = f;
        const c = await pinConn(workspace);
        const cfg = await saveEngine(c, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), category);
        return text(`Pin engine "${category}" ${cfg.enabled ? "ON" : "off"} for ${c.label}: ${cfg.times.join(", ")} ${cfg.tz}, ${cfg.daysAhead} days ahead, cap $${cfg.capUsd}/month, model ${cfg.model}, board "${cfg.boardName}", link ${cfg.link ?? "none"}.`);
      }),
  );
  const pwS = z.object({ workspace: z.string().trim() });
  server.registerTool(
    "pin_engine_status",
    { title: "Pin engine status", description: "Per category: board, queue (pins scheduled ahead, until when), open slots, posted/failed counts and this month's image spend.", inputSchema: pwS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const c = await pinConn(pwS.parse(args).workspace);
        const cats = Object.keys(enginesOf(c));
        if (!cats.length) return text("The pin engine was never set up for this account (pin_engine_setup).");
        const lines = [];
        for (const cat of cats) {
          const s = await engineStatus(c, cat);
          lines.push(`${cat} → "${s.config!.boardName}": ${s.config!.enabled ? "ON" : "off"} · queued ${s.queued} (until ${s.queuedUntil ?? "–"}), open slots ${s.openSlots}, posted ${s.posted}, failed ${s.failed}, spent this month $${s.spentThisMonthUsd} of $${s.config!.capUsd}, last made ${s.lastMade ?? "never"}.`);
        }
        return text(lines.join("\n"));
      }),
  );
  const prS = z.object({ workspace: z.string().trim(), category: z.string().trim().toLowerCase().optional().describe("Default palette."), max: z.number().int().min(1).max(30).optional().describe("Most pins to make now (default: every open slot, up to 21).") });
  server.registerTool(
    "pin_engine_run",
    { title: "Run the pin engine now", description: "Makes and schedules palette pins for the open slots now instead of waiting for the daily cron. Works while the engine is off too (for a first batch to review). Costs about $0.037 a pin.", inputSchema: prS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = prS.parse(args);
        const c = await pinConn(f.workspace);
        const r = await runPaletteEngine(c, { max: f.max, force: true, category: f.category ?? "palette" });
        return text(`Made ${r.made}, failed ${r.failed}, spent $${r.spentUsd}.${r.skipped ? ` ${r.skipped}` : ""}${r.errors.length ? ` Errors: ${r.errors.slice(0, 3).join(" | ")}` : ""}`);
      }),
  );

  const ucS = z.object({ workspace: z.string().trim(), username: z.string().trim().optional().describe("Pinterest username of an account connected in Composio. Leave empty to list them.") });
  server.registerTool(
    "pinterest_use_composio",
    {
      title: "Post this workspace's pins through Composio",
      description: "Our Pinterest app is on Trial (pins visible only to the owner). This routes the workspace's Pinterest connection through the owner's Composio account with that username, so pins post publicly and the account numbers are real. Without a username it lists the Composio Pinterest accounts.",
      inputSchema: ucS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = ucS.parse(args);
        if (!f.username) {
          const list = await listComposioPinterest();
          return text(list.length ? `Composio Pinterest accounts: ${list.map((a) => "@" + a.username).join(", ")}.` : "No active Pinterest account in Composio.");
        }
        const c = await pinConn(f.workspace);
        const r = await useComposioFor(c, f.username);
        return text(`${f.workspace} now posts to Pinterest through Composio as @${r.username}; ordinary posts go to "${r.boardName ?? "–"}", the pin engine posts to its own board on that account.`);
      }),
  );

  const pbS = z.object({ workspace: z.string().trim() });
  server.registerTool(
    "pinterest_boards",
    { title: "Pinterest boards (categories)", description: "Boards of the workspace's Pinterest account (through Composio), refreshed now. Pass a board id as fields.boardId in schedule_post to post into that category.", inputSchema: pbS },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const c = await pinConn(pbS.parse(args).workspace);
        const boards = await refreshComposioBoards(c);
        const eng = Object.entries(enginesOf(c)).map(([k, e]) => [e.boardId, k] as const);
        return text(boards.map((b) => `- ${b.name} (${b.id})${eng.filter(([id]) => id === b.id).map(([, k]) => ` · pin engine: ${k}`).join("")}`).join("\n") || "No boards.");
      }),
  );
  const baS = z.object({ workspace: z.string().trim(), name: z.string().trim().min(2).max(50), description: z.string().trim().max(500).optional() });
  server.registerTool(
    "pinterest_board_add",
    { title: "Add a Pinterest board (category)", description: "Creates a public board on the workspace's Pinterest account (through Composio), or returns the one with that name.", inputSchema: baS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = baS.parse(args);
        const c = await pinConn(f.workspace);
        const b = await addComposioBoard(c, f.name, f.description ?? "");
        return text(`${b.created ? "Created" : "Already there"}: ${b.name} (${b.id}).`);
      }),
  );

  // ─── Service keys (Claude, Gemini, vidIQ, OpenRouter, Modal) ───
  const svcIds = SERVICES.map((x) => x.id) as [string, ...string[]];
  server.registerTool(
    "service_keys_list",
    { title: "Service keys", description: "Which outside-service keys are saved (Claude, Gemini, vidIQ, OpenRouter, Modal): hint, test status and last test message. Never returns a key.", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    async () =>
      guard(key, "crm:read") ??
      run(async () => {
        const saved = new Map((await serviceKeysOf(userId)).map((k) => [k.service, k]));
        return text(
          SERVICES.map((x) => {
            const k = saved.get(x.id);
            return k ? `- ${x.id}: ${k.status} (key ${k.hint}${k.lastTestedAt ? `, tested ${k.lastTestedAt.toISOString().slice(0, 16)}` : ""}) ${k.lastTestMessage ?? ""}` : `- ${x.id}: not saved${x.envFallback && process.env[x.envFallback] ? " (server key in use)" : ""}`;
          }).join("\n"),
        );
      }),
  );
  const stS = z.object({ service: z.enum(svcIds) });
  server.registerTool(
    "service_key_test",
    { title: "Test a service key", description: "Runs the free check for a saved key and records the result.", inputSchema: stS },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const r = await testServiceKey(userId, stS.parse(args).service);
        return text(`${r.ok ? "OK" : "FAILED"}: ${r.message}`, !r.ok);
      }),
  );
  const ssS = z.object({
    service: z.enum(svcIds),
    key: z.string().optional().describe("Single-part key (Claude, Gemini, vidIQ, OpenRouter)."),
    tokenId: z.string().optional().describe("Modal token id (ak-…)."),
    tokenSecret: z.string().optional().describe("Modal token secret (as-…)."),
  });
  server.registerTool(
    "service_key_set",
    { title: "Save a service key", description: "Saves (replaces) an outside-service key encrypted, then tests it. The key is never returned.", inputSchema: ssS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { service, ...rest } = ssS.parse(args);
        const r = await saveServiceKey(userId, service, rest);
        return text(`Saved ${service} key ${r.hint}. Test ${r.test.ok ? "OK" : "FAILED"}: ${r.test.message}`, !r.test.ok);
      }),
  );
  const ypS = z.object({
    item: z.string().uuid().describe("The video's work item id."),
    title: z.string().trim().min(1).max(100),
    description: z.string().max(5000),
    tags: z.array(z.string().trim().max(60)).max(30).default([]),
    publishAt: z.string().describe("When YouTube makes it public, ISO 8601 with offset, 15 min to 60 days ahead."),
    categoryId: z.string().regex(/^\d+$/).optional().describe("YouTube category id; default 27 (Education)."),
    language: z.string().trim().max(10).optional().describe("Default en."),
    captionsSrt: z.string().max(200_000).optional().describe("SRT text of the captions (optional)."),
  });
  server.registerTool(
    "youtube_publish",
    {
      title: "Publish an approved video to YouTube",
      description:
        "Uploads the item's finished film to its workspace's own YouTube channel by API: private, goes public at publishAt, AI disclosure on, not for kids, captions and the cover as thumbnail. Refuses unless the owner approved the item in the dashboard, every earlier step is finished and it was never uploaded. Ticks the publish step with the link.",
      inputSchema: ypS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { item, ...input } = ypS.parse(args);
        const r = await publishItemToYoutube(userId, item, input);
        return text(`Uploaded https://youtu.be/${r.videoId}: status ${JSON.stringify(r.status)}; captions ${r.captions}; thumbnail ${r.thumbnail}.`);
      }),
  );
  const nsS = z.object({ item: z.string().uuid().describe("The video's work item id.") });
  server.registerTool(
    "youtube_next_slot",
    {
      title: "Next free publish time",
      description: "The next free publish time for this video on its channel: 22:30 Dhaka, at least 2 hours ahead, one upload a day (two reels a day when the plan has 8 or more a week), within the plan's reels and long videos a week (Mon-Sun). Use this time for youtube_publish; publish and reschedule refuse a taken day.",
      inputSchema: nsS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const r = await nextSlotFor(userId, nsS.parse(args).item);
        return text(`${r.at} (${r.reel ? "reel" : "long video"})`);
      }),
  );
  const rsS = z.object({ item: z.string().uuid().describe("The video's work item id."), publishAt: z.string().describe("New public time, ISO 8601 with offset; must be a free slot (see youtube_next_slot).") });
  server.registerTool(
    "youtube_reschedule",
    {
      title: "Move a scheduled YouTube video",
      description: "Moves a video this CRM uploaded by API to a new public time, only while it is still private and waiting, and only to a free slot. Changes nothing else.",
      inputSchema: rsS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = rsS.parse(args);
        const r = await rescheduleYoutube(userId, f.item, f.publishAt);
        return text(`Moved https://youtu.be/${r.videoId} from ${r.from} to ${r.to}.`);
      }),
  );
  const muS = z.object({ item: z.string().uuid(), kind: z.enum(["video", "cover"]).default("video") });
  server.registerTool(
    "item_media_url",
    { title: "Link to an item's film or cover", description: "A one-hour download link to the item's finished film (or cover), for reviewers on any machine. Read-only.", inputSchema: muS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = muS.parse(args);
        const it = await findWorkItem(userId, f.item);
        const media = (it?.payload as { media?: { videoKey?: string; coverKey?: string; durationS?: number } } | null)?.media;
        if (!it || !(f.kind === "cover" ? media?.coverKey : media?.videoKey)) return text("This item has no such file.", true);
        const { exp, sig } = signMediaLink(it.id, f.kind);
        const base = process.env.NEXT_PUBLIC_APP_URL || "https://webdevarif.com";
        return text(`${base}/api/crm/item-media?item=${it.id}&kind=${f.kind}&exp=${exp}&sig=${sig}\nValid 1 hour.${media?.durationS ? ` Film ${media.durationS} s.` : ""}`);
      }),
  );
  const mpS = z.object({ item: z.string().uuid(), kind: z.enum(["video", "cover"]).default("video") });
  server.registerTool(
    "item_media_upload_url",
    {
      title: "Link to attach a film or cover",
      description:
        "A one-hour upload link for an agent to attach the item's finished film (video/mp4, max 400 MB; add &dur=<seconds>&w=<px>&h=<px>) or cover (png/jpeg). POST the file as the body with its Content-Type. The item then points at the new file; earlier files stay.",
      inputSchema: mpS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = mpS.parse(args);
        const it = await findWorkItem(userId, f.item);
        if (!it) return text("No item with that id.", true);
        const { exp, sig } = signMediaLink(it.id, f.kind, 3600, Date.now(), undefined, "put");
        const base = process.env.NEXT_PUBLIC_APP_URL || "https://webdevarif.com";
        return text(`${base}/api/crm/item-media?item=${it.id}&kind=${f.kind}&exp=${exp}&sig=${sig}\nPOST the file with Content-Type ${f.kind === "video" ? "video/mp4" : "image/png"}. Valid 1 hour.`);
      }),
  );
  const ybS = z.object({ workspace: z.string().trim(), clipKey: z.string().trim().describe("R2 key of a test clip under production/<user>/probe/."), keep: z.boolean().default(false) });
  server.registerTool(
    "youtube_upload_probe",
    { title: "Test the YouTube upload path", description: "Uploads a short test clip as unlisted to the workspace's channel, reads back the status YouTube gave it (private = locked for unaudited API projects), then deletes it.", inputSchema: ybS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = ybS.parse(args);
        const r = await probeYoutubeUpload(userId, f.workspace, f.clipKey, f.keep);
        return text(`Probe ${r.videoId}: asked ${r.asked}, YouTube status ${JSON.stringify(r.status)}; deleted ${r.deleted}.`);
      }),
  );

  const fpS = z.object({
    item: z.string().uuid().describe("The video's work item id."),
    description: z.string().trim().min(1).max(5000).describe("The Facebook caption (no links; keep the AI line and the sources)."),
    publishAt: z.string().describe("When the reel goes public, ISO 8601 with offset, 15 minutes to 28 days ahead."),
    title: z.string().trim().max(255).optional(),
  });
  server.registerTool(
    "facebook_reel_publish",
    {
      title: "Schedule an approved reel on the Facebook Page",
      description:
        "Uploads the item's attached film to the workspace's Facebook Page as a Reel scheduled for publishAt, AI label on, with the attached cover. Refused unless the owner approved the item in the CRM and its Facebook step is open; never posts twice. Also closes the matching 'FB · ...' calendar item of that day.",
      inputSchema: fpS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = fpS.parse(args);
        const r = await publishItemToFacebook(userId, f.item, { description: f.description, publishAt: f.publishAt, title: f.title });
        return text(`Scheduled on Facebook: reel ${r.videoId} for ${r.publishAt}. Cover: ${r.thumbnail === true ? "yes" : r.thumbnail || "none"}. Status ${JSON.stringify(r.status)}.`);
      }),
  );
  const sttS = z.object({
    audioBase64: z.string().min(16).max(34_000_000).describe("The audio file as base64 (mp3, ogg, m4a, wav, flac, webm; up to 24 MB). Not a data: URL."),
    filename: z.string().trim().max(120).default("audio.mp3").describe("File name with the right extension, e.g. voice.mp3."),
    language: z.string().trim().max(5).optional().describe("ISO language, e.g. en or bn. Faster and more exact when given."),
    prompt: z.string().trim().max(800).optional().describe("Spelling hints: names and terms in the audio."),
    model: z.enum(STT_MODELS).default("whisper-large-v3"),
  });
  server.registerTool(
    "speech_to_text",
    {
      title: "Speech to text (Groq Whisper)",
      description:
        "Transcribes audio with word times through Groq (the key saved in Connections & keys; free tier about 2 hours of audio a day). Returns JSON {text, language, durationSec, words: [[word, start, end]], segments}.",
      inputSchema: sttS,
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = sttS.parse(args);
        const bytes = Uint8Array.from(Buffer.from(f.audioBase64, "base64"));
        const t = await speechToText(userId, bytes, { filename: f.filename, language: f.language, prompt: f.prompt, model: f.model });
        return text(JSON.stringify(t));
      }),
  );

  const fbpS = z.object({ workspace: z.string().trim(), clipKey: z.string().trim().describe("R2 key of a test clip under production/<user>/probe/."), moveTest: z.boolean().default(false).describe("Also move the scheduled test reel to a new time (the Move button's path).") });
  server.registerTool(
    "facebook_reel_probe",
    { title: "Test the Facebook Reels path", description: "Uploads a short test clip to the workspace's Facebook Page as a reel scheduled 27 days ahead (never public), reads its status, then deletes it.", inputSchema: fbpS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = fbpS.parse(args);
        const w = await findWorkspace(userId, f.workspace);
        if (!w) return text(`No workspace "${f.workspace}".`, true);
        const r = await probeFacebookReel(userId, w.id, f.clipKey, f.moveTest);
        return text(`Probe reel ${r.videoId}: status ${JSON.stringify(r.status)}; deleted ${r.deleted}.`);
      }),
  );

  const srS = z.object({ service: z.enum(svcIds) });
  server.registerTool(
    "service_key_remove",
    { title: "Remove a service key", description: "Deletes a saved outside-service key.", inputSchema: srS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const gone = await removeServiceKey(userId, srS.parse(args).service);
        return text(gone ? "Removed." : "There was no key to remove.");
      }),
  );
}


export const CHANNEL_TOOL_SCOPES: Record<string, "crm:read" | "crm:write"> = {
  production_summary: "crm:read",
  channel_plan_get: "crm:read",
  channel_plan_set: "crm:write",
  channel_videos: "crm:read",
  channel_video_tag: "crm:write",
  channel_ideas: "crm:read",
  channel_idea_set: "crm:write",
  channel_translate_draft: "crm:read",
  channel_translate_apply: "crm:write",
  workspace_icon_from_url: "crm:write",
  pinterest_overview: "crm:read",
  pin_engine_setup: "crm:write",
  pin_engine_status: "crm:read",
  pin_engine_run: "crm:write",
  pinterest_use_composio: "crm:write",
  pinterest_boards: "crm:read",
  pinterest_board_add: "crm:write",
  service_keys_list: "crm:read",
  service_key_test: "crm:read",
  service_key_set: "crm:write",
  service_key_remove: "crm:write",
  youtube_publish: "crm:write",
  youtube_upload_probe: "crm:write",
  facebook_reel_publish: "crm:write",
  facebook_reel_probe: "crm:write",
  speech_to_text: "crm:read",
  youtube_next_slot: "crm:read",
  youtube_reschedule: "crm:write",
  item_media_url: "crm:read",
  item_media_upload_url: "crm:write",
};

