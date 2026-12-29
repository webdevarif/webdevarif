import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { findWorkspace, type ApiKeyRow } from "@kit/database";

import { ProfileInput, ROLES, channelPlanBySlug, loadChannelPlan, planSummary, tagVideo, updateChannelProfile } from "@/lib/crm/channel-plan";
import { parseNiches } from "@/lib/crm/channel-growth";
import { CrmError } from "@/lib/crm/service";

/** YouTube channel plans over MCP: profile, micro-niche tags, the weekly verdict. */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): Text => ({ content: [{ type: "text", text: body }], ...(isError ? { isError: true } : {}) });
const guard = (key: ApiKeyRow, scope: "crm:read" | "crm:write") => (key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope.`, true));
async function run(fn: () => Promise<Text>): Promise<Text> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError) return text(err.message, true);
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
        const { workspace, microNichesText, ...rest } = sS.parse(args);
        const w = await ws(workspace);
        const input = { ...rest, ...(microNichesText !== undefined ? { microNiches: parseNiches(microNichesText) } : {}) };
        const row = await updateChannelProfile(userId, w, input, "mcp");
        return text(`Saved. ${w.name}: ${row.role}, ${row.microNiches.length} micro-niche(s)${row.phoneLabel ? `, phone ${row.phoneLabel}${row.phoneVerifiedOn ? ` (${row.phoneVerifiedOn})` : ""}` : ""}.`);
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
            .map((v) => `- ${v.videoId} [${v.format}] ${v.publishedDay} · ${v.microNiche ?? "untagged"} · views ${v.views} · 48h ${v.views48h ?? "–"} · 7d ${v.views7d ?? "–"} · ${v.title}`)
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
}

export const CHANNEL_TOOL_SCOPES: Record<string, "crm:read" | "crm:write"> = {
  channel_plan_get: "crm:read",
  channel_plan_set: "crm:write",
  channel_videos: "crm:read",
  channel_video_tag: "crm:write",
};

