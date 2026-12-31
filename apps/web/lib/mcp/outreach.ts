import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { createOutreach, findWorkspace, getOutreachById, listManualDrafts, listOutreachEvents, listOutreachPage, logActivity, type ApiKeyRow, type OutreachTrackerRow } from "@kit/database";

import { EVENT_KINDS, PROSPECT_STATUSES, STATUS_LABEL, logProspectEvent, setProspectStatus, who } from "@/lib/crm/outreach";
import { CrmError } from "@/lib/crm/service";
import { discardManualDraft, optOut, sendManualFollowup, setManualDraft, setProspectKind, type ManualDraft } from "@/lib/outreach/manual";
import { KIND_LABEL, LANGUAGE_RE, PROSPECT_KINDS, kindOf } from "@/lib/outreach/manual-rules";
import { mailHostOf } from "@/lib/outreach/mx";
import { sendProspect } from "@/lib/outreach/send";
import { addWorkspaceLesson, setMapsSource, workspaceLearning } from "@/lib/outreach/learn";
import { ANGLES, angleScore } from "@/lib/outreach/learning";
import { MAPS_MAX_CALLS_PER_DAY, MAPS_MAX_PER_DAY, mapsDoneReason } from "@/lib/leads/maps-rules";

/** Outreach (prospects) over MCP, under the crm:read / crm:write scopes. */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): Text => ({ content: [{ type: "text", text: body }], ...(isError ? { isError: true } : {}) });
const guard = (key: ApiKeyRow, scope: "crm:read" | "crm:write" | "outreach:send") =>
  key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope.`, true);
async function run(fn: () => Promise<Text>): Promise<Text> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

const tags = (r: OutreachTrackerRow) => {
  const d = (r.leadData ?? {}) as { optOut?: boolean };
  return `${kindOf(r.leadData) === "winback" ? " [Win-back]" : ""}${d.optOut ? " [Do not contact]" : ""}`;
};
const line = (r: OutreachTrackerRow) =>
  `- ${who(r)} [${STATUS_LABEL[r.status] ?? r.status}]${tags(r)}${r.contactEmail ? ` · ${r.contactEmail}` : ""}${r.nextFollowUpAt ? ` · follow up ${r.nextFollowUpAt.toISOString().slice(0, 10)}` : ""}\n  id: ${r.id}`;
const manualLine = (m: ManualDraft) =>
  `  follow-up draft (${m.language}, by ${m.by}, ${m.at.slice(0, 16).replace("T", " ")}): ${m.subject ? `subject "${m.subject}" · ` : ""}${m.threaded ? "reply in thread" : "new mail"}${m.problems.length ? ` · problems: ${m.problems.join("; ")}` : " · ready for Arif"}${m.failed ? ` · last send failed: ${m.failed}` : ""}`;

export function registerOutreachTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;

  const lS = z.object({
    workspace: z.string().trim().optional().describe("Workspace slug, name or id; omit for all."),
    status: z.enum([...PROSPECT_STATUSES, "contacted"] as [string, ...string[]]).optional(),
    query: z.string().trim().max(200).optional().describe("Name, company, email or site."),
    sort: z.enum(["recent", "followup", "name", "value"]).default("recent"),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
  });
  server.registerTool(
    "outreach_list",
    { title: "Prospects", description: "Prospects with status and next follow-up, paged. Filter by workspace, status, or a search.", inputSchema: lS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = lS.parse(args);
        const ws = f.workspace ? await findWorkspace(userId, f.workspace) : null;
        if (f.workspace && !ws) throw new CrmError(`No workspace "${f.workspace}".`);
        const r = await listOutreachPage(userId, { scope: ws?.id, status: f.status, q: f.query, sort: f.sort, limit: f.limit, offset: f.offset });
        return text(r.rows.length ? `${r.total} prospect(s), showing ${f.offset + 1} to ${f.offset + r.rows.length}:\n${r.rows.map(line).join("\n")}` : "No prospects match.");
      }),
  );

  const gS = z.object({ id: z.string().uuid() });
  server.registerTool(
    "outreach_get",
    { title: "One prospect", description: "A prospect with its full history (messages both ways, calls, notes, status changes), newest first.", inputSchema: gS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const { id } = gS.parse(args);
        const row = await getOutreachById(id, userId);
        if (!row) throw new CrmError("No prospect with that id.");
        const ev = await listOutreachEvents(userId, id);
        const d = (row.leadData ?? {}) as { manual?: ManualDraft; draft?: { subject?: string; problems?: string[]; manual?: boolean; language?: string }; optOutReason?: string; optOutScope?: string };
        return text(
          [
            line(row),
            `  type: ${KIND_LABEL[kindOf(row.leadData)]}${d.optOutReason ? ` · do not contact (${d.optOutScope ?? "address"}): ${d.optOutReason}` : ""}${row.leadStage ? ` · stage: ${row.leadStage}` : ""}`,
            ...(d.draft?.subject ? [`  first-mail draft${d.draft.manual ? " (hand-written)" : ""}: "${d.draft.subject}"${d.draft.problems?.length ? ` · problems: ${d.draft.problems.join("; ")}` : ""}`] : []),
            ...(d.manual ? [manualLine(d.manual)] : []),
            ...ev.map(
              (e) =>
                `  ${e.occurredAt.toISOString().slice(0, 16).replace("T", " ")} ${e.kind === "status" ? `status ${e.fromStatus ?? "?"} → ${e.toStatus}` : `${e.kind}${e.direction ? ` (${e.direction})` : ""}`}${e.subject ? ` · ${e.subject}` : ""}${e.body ? ` — ${e.body.slice(0, 300).replace(/\n/g, " ")}` : ""} [${e.source}]`,
            ),
          ].join("\n"),
        );
      }),
  );

  const aS = z.object({
    workspace: z.string().trim().optional().describe("Workspace slug; omit for personal outreach."),
    companyName: z.string().trim().max(200).optional(),
    contactName: z.string().trim().max(150).optional(),
    contactEmail: z.string().trim().email().max(255).optional(),
    website: z.string().trim().max(500).optional(),
    channel: z.enum(["email", "linkedin", "facebook", "call", "other"]).default("email"),
    priority: z.enum(["low", "medium", "high", "hot"]).default("medium"),
    estimatedValue: z.number().int().min(0).optional(),
    source: z.string().trim().max(100).optional(),
    notes: z.string().trim().max(3000).optional(),
    type: z.enum(PROSPECT_KINDS).default("cold").describe("winback = a merchant who installed the app before (consent route): mailed only on Arif's click."),
  });
  server.registerTool(
    "outreach_add",
    { title: "Add a prospect", description: "Adds a prospect as To contact. An existing prospect with the same email in that workspace is returned unchanged.", inputSchema: aS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, type, ...v } = aS.parse(args);
        if (!v.companyName && !v.contactName && !v.contactEmail) throw new CrmError("Give at least a company, a name or an email.");
        const ws = workspace ? await findWorkspace(userId, workspace) : null;
        if (workspace && !ws) throw new CrmError(`No workspace "${workspace}".`);
        if (v.contactEmail) {
          const same = await listOutreachPage(userId, { scope: ws?.id ?? null, q: v.contactEmail, limit: 5 });
          const hit = same.rows.find((r) => r.contactEmail?.toLowerCase() === v.contactEmail!.toLowerCase());
          if (hit) return text(`Already there: ${line(hit)}`);
        }
        if (v.contactEmail && v.channel === "email") {
          const host = await mailHostOf(v.contactEmail);
          if (!host.ok) throw new CrmError(`Not added: ${host.reason}.`);
        }
        const row = await createOutreach({ userId, workspaceId: ws?.id ?? null, ...v, status: "draft", companyName: v.companyName ?? null, ...(type === "winback" ? { leadData: { kind: "winback" } } : {}) });
        if (v.notes) await logProspectEvent(userId, row.id, { kind: "note", body: v.notes }, "mcp");
        await logActivity({ userId, workspaceId: ws?.id ?? null, kind: "outreach_added", summary: `New prospect: ${who(row)}`, source: "mcp" });
        return text(`Added ${line(row)}`);
      }),
  );

  const eS = z.object({
    id: z.string().uuid().describe("Prospect id."),
    kind: z.enum(EVENT_KINDS),
    subject: z.string().trim().max(300).optional(),
    body: z.string().trim().max(10000).optional().describe("What was written or said."),
    at: z.string().datetime({ offset: true }).optional().describe("When it happened, ISO with offset. Default now."),
    nextFollowUpDays: z.number().int().min(0).max(90).optional(),
    externalId: z.string().trim().max(200).optional().describe("Message id (e.g. Gmail id) so the same message is stored once."),
  });
  server.registerTool(
    "outreach_log",
    {
      title: "Log on a prospect",
      description: "Adds a history line: sent (we wrote), reply (they wrote), followup, call, meeting, note. Sending moves To contact to Contacted; a reply moves earlier stages to Replied; follow-up days are set automatically unless given.",
      inputSchema: eS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = eS.parse(args);
        const r = await logProspectEvent(userId, f.id, { kind: f.kind, subject: f.subject, body: f.body, at: f.at ? new Date(f.at) : undefined, nextFollowUpDays: f.nextFollowUpDays, externalId: f.externalId }, "mcp");
        return text(`${r.event ? "Logged" : "Already logged (same message id)"}: ${line(r.prospect)}`);
      }),
  );

  const sS = z.object({ id: z.string().uuid(), status: z.enum(PROSPECT_STATUSES), note: z.string().trim().max(1000).optional().describe("Why, e.g. their words when they said no.") });
  server.registerTool(
    "outreach_set_status",
    { title: "Change prospect status", description: "To contact, Contacted (sent), Replied, Interested, Won, Lost (they said no), No answer (ghosted). Recorded in the history.", inputSchema: sS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = sS.parse(args);
        const r = await setProspectStatus(userId, f.id, f.status as never, { note: f.note, source: "mcp" });
        return text(line(r));
      }),
  );

  const dS = z.object({
    workspace: z.string().trim().describe("Workspace slug, name or id."),
    limit: z.number().int().min(1).max(50).default(20),
  });
  server.registerTool(
    "outreach_drafts",
    { title: "Email drafts waiting", description: "Drafts waiting to be sent: first mails (approved, AI drafts, hand-written ones at Check by hand) and hand-written follow-ups, with subject and any check problems.", inputSchema: dS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = dS.parse(args);
        const ws = await findWorkspace(userId, f.workspace);
        if (!ws) throw new CrmError(`No workspace "${f.workspace}".`);
        const r = await listOutreachPage(userId, { scope: ws.id, stage: "approved", sort: "recent", limit: f.limit, offset: 0 });
        const d = await listOutreachPage(userId, { scope: ws.id, stage: "drafted", sort: "recent", limit: f.limit, offset: 0 });
        const c = await listOutreachPage(userId, { scope: ws.id, stage: "check", sort: "recent", limit: f.limit, offset: 0 });
        const hand = c.rows.filter((p) => ((p.leadData ?? {}) as { draft?: { manual?: boolean } }).draft?.manual);
        const rows = [...r.rows, ...d.rows, ...hand].slice(0, f.limit);
        const fus = await listManualDrafts(userId, ws.id, f.limit);
        if (!rows.length && !fus.length) return text("No drafts waiting.");
        const first = rows.map((p) => {
          const ld = (p.leadData ?? {}) as { fit?: { fit?: string; score?: number }; draft?: { subject?: string; problems?: string[]; manual?: boolean } };
          return `${line(p)}\n  first mail · stage: ${p.leadStage}${ld.draft?.manual ? " · hand-written" : ` · fit: ${ld.fit?.fit ?? "?"} ${ld.fit?.score ?? ""}`} · subject: ${ld.draft?.subject ?? "-"}${ld.draft?.problems?.length ? ` · problems: ${ld.draft.problems.join("; ")}` : ""}`;
        });
        const follow = fus.map((p) => `${line(p)}\n${manualLine(((p.leadData ?? {}) as { manual: ManualDraft }).manual)}`);
        return text([...first, ...follow].join("\n"));
      }),
  );

  const xS = z.object({
    id: z.string().uuid().describe("Prospect id from outreach_drafts."),
    which: z.enum(["first", "followup"]).optional().describe("first = the first-mail draft; followup = the hand-written follow-up. Default: followup when one is waiting and the store was contacted, else first."),
  });
  server.registerTool(
    "outreach_send",
    {
      title: "Send one outreach email",
      description:
        "Sends this prospect's draft now from its workspace's connected mailbox: the first mail, or a waiting hand-written follow-up. Refused when the draft has problems, the address was used before, the store or its domain asked not to be contacted, the daily limit is reached, or the prospect is a win-back (those go only on Arif's click in the CRM). Needs the outreach:send scope.",
      inputSchema: xS,
    },
    async (args: unknown) =>
      guard(key, "outreach:send") ??
      run(async () => {
        const f = xS.parse(args);
        const row = await getOutreachById(f.id, userId);
        if (!row) throw new CrmError("No prospect with that id.");
        const hasFollowup = !!((row.leadData ?? {}) as { manual?: unknown }).manual;
        const which = f.which ?? (hasFollowup && row.status !== "draft" ? "followup" : "first");
        const r = which === "followup" ? await sendManualFollowup(userId, f.id, "mcp") : await sendProspect(userId, f.id, "mcp");
        return text(r.message, !r.ok);
      }),
  );

  const wS = z.object({
    id: z.string().uuid().describe("Prospect id."),
    kind: z.enum(["first", "followup"]).optional().describe("first = the first mail (store not contacted yet); followup = a later mail to a contacted store. Default from the prospect's status."),
    subject: z.string().trim().max(90).optional().describe("Needed for a first mail, and for a follow-up when the CRM does not know the first mail's thread (then it goes as a new mail)."),
    body: z.string().trim().min(20).max(4000).describe("Plain text, no signature (it is added). One link at most: the store's own preview, or the App Store listing for first mails and win-backs."),
    language: z.string().trim().regex(LANGUAGE_RE).default("en").describe("Language code of the mail, e.g. en, fr. Not English: a free-LLM facts check runs."),
  });
  server.registerTool(
    "outreach_draft_set",
    {
      title: "Put a hand-written draft on a prospect",
      description:
        "Saves a human-written first mail or follow-up on a prospect. Runs the same checks as AI drafts (facts only, no unbuilt features, links, prices, rival names, length) plus a facts check by the free LLM for non-English mails. A first mail lands at 'Check by hand' in the normal draft flow; a follow-up waits in the prospect sheet. Never sends by itself. Saving again replaces the waiting draft.",
      inputSchema: wS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = wS.parse(args);
        const r = await setManualDraft(userId, f.id, { kind: f.kind, subject: f.subject ?? null, body: f.body, language: f.language }, "mcp");
        return text(`${r.message}\nkind: ${r.kind}${r.problems.length ? `\nproblems: ${r.problems.join("; ")}` : ""}`);
      }),
  );

  const xdS = z.object({ id: z.string().uuid() });
  server.registerTool(
    "outreach_draft_discard",
    { title: "Discard a hand-written follow-up", description: "Drops the hand-written follow-up waiting on a prospect (first-mail drafts are rejected in the CRM instead).", inputSchema: xdS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const r = await discardManualDraft(userId, xdS.parse(args).id, "mcp");
        return text(r.message, !r.ok);
      }),
  );

  const oS = z.object({
    id: z.string().uuid().optional().describe("Prospect id. Or give email (+ workspace) when there is no prospect yet."),
    email: z.string().trim().email().max(255).optional(),
    workspace: z.string().trim().optional().describe("Workspace slug, with email."),
    scope: z.enum(["domain", "address"]).default("domain").describe("domain (default) = the address AND its whole company domain and store; a free mailbox (gmail.com…) is always address only."),
    reason: z.string().trim().min(3).max(500).describe("Their words or why, e.g. 'Replied: please do not email me again'."),
  });
  server.registerTool(
    "outreach_opt_out",
    {
      title: "Do not contact",
      description: "Stops every future mail (first mails, follow-ups, from any prospect) to this address and, by default, its company domain and store. Marks the prospect Lost and drops waiting drafts. Use when someone asks not to be messaged.",
      inputSchema: oS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = oS.parse(args);
        const r = await optOut(userId, { id: f.id, email: f.email, workspace: f.workspace, scope: f.scope, reason: f.reason }, "mcp");
        return text(`${r.message}\nid: ${r.id}`);
      }),
  );

  const tS = z.object({ id: z.string().uuid(), type: z.enum(PROSPECT_KINDS).describe("cold = scraped/found lead; winback = a merchant who installed the app before."), note: z.string().trim().max(500).optional() });
  server.registerTool(
    "outreach_set_type",
    {
      title: "Cold lead or win-back",
      description: `Marks a prospect as a cold lead or a win-back (installed the app before). Win-backs are mailed only when Arif presses Send in the CRM, up to 3 a day, not counted in the cold daily limit, and their follow-ups are drafts for him.`,
      inputSchema: tS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = tS.parse(args);
        const r = await setProspectKind(userId, f.id, f.type, f.note, "mcp");
        return text(r.message, !r.ok);
      }),
  );

  const wsOf = async (ref: string) => {
    const ws = await findWorkspace(userId, ref);
    if (!ws) throw new CrmError(`No workspace "${ref}".`);
    return ws;
  };

  const leS = z.object({ workspace: z.string().trim().min(1).describe("Workspace slug, name or id.") });
  server.registerTool(
    "outreach_learning",
    {
      title: "What cold mail has learned",
      description:
        "For a workspace's cold mail: first mails sent per angle (how the mail opens) with preview opens, replies and positive replies, the score that steers the next drafts, the lessons every draft and the automatic pre-send check must follow, and today's Google Maps lead source (on/off, stores with an email added today of the daily target, searches used, the last search).",
      inputSchema: leS,
      annotations: { readOnlyHint: true },
    },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = leS.parse(args);
        const ws = await wsOf(f.workspace);
        const l = await workspaceLearning(userId, ws.id);
        const angles = l.stats.map((s) => `- ${ANGLES[s.angle].label} (${s.angle}): sent ${s.sent}, preview opened ${s.opened}, replied ${s.replied}, positive ${s.positive}, score ${angleScore(s).toFixed(2)}`);
        const m = l.maps;
        const maps = !m
          ? "Google Maps leads: no mailbox connected."
          : `Google Maps leads: ${m.enabled ? "on" : "off"} · today ${m.added}/${m.perDay} stores with an email · searches ${m.calls}/${MAPS_MAX_CALLS_PER_DAY}${mapsDoneReason(m) && m.enabled ? ` (${mapsDoneReason(m)})` : ""}${m.last ? ` · last: "${m.last.query}" ${m.last.places} places, ${m.last.shopify} Shopify, ${m.last.added} with email (${m.last.at.slice(0, 16).replace("T", " ")} UTC)` : ""}`;
        const lessons = l.lessons.length ? l.lessons.map((x) => `- [${x.source}${x.from ? `, ${x.from}` : ""}, ${x.at.slice(0, 10)}] ${x.text}`).join("\n") : "- none yet";
        return text(`Mailbox: ${l.mailbox ?? "none"}\nAngles:\n${angles.join("\n")}\nLessons:\n${lessons}\n${maps}`);
      }),
  );

  const laS = z.object({ workspace: z.string().trim().min(1), text: z.string().trim().min(8).max(300).describe("One rule for future cold mails, e.g. what a store objected to or what drew replies.") });
  server.registerTool(
    "outreach_lesson_add",
    {
      title: "Teach cold mail a lesson",
      description: "Adds one lesson to the workspace's cold mail. Every new draft and the automatic pre-send check follow the newest 12. Duplicates are merged; at most 25 are kept.",
      inputSchema: laS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = laS.parse(args);
        const ws = await wsOf(f.workspace);
        const ok = await addWorkspaceLesson(userId, ws.id, { at: new Date().toISOString(), text: f.text, source: key.name?.toLowerCase().includes("hermes") ? "analyst" : "owner", from: null });
        if (!ok) throw new CrmError("This workspace has no mailbox connected, so it has no cold mail to teach.");
        await logActivity({ userId, workspaceId: ws.id, kind: "outreach_step", summary: `Cold mail lesson added: ${f.text.slice(0, 160)}`, source: "mcp" });
        return text("Lesson saved. The next drafts follow it.");
      }),
  );

  const msS = z.object({ workspace: z.string().trim().min(1), enabled: z.boolean().optional(), perDay: z.number().int().min(1).max(MAPS_MAX_PER_DAY).optional().describe("Stores with an email to add a day.") });
  server.registerTool(
    "outreach_lead_source_set",
    {
      title: "Daily Google Maps leads",
      description: `Turns the daily Google Maps lead source on or off for a workspace and sets how many Shopify stores with an email it adds a day (1 to ${MAPS_MAX_PER_DAY}, at most ${MAPS_MAX_CALLS_PER_DAY} searches a day). Found stores go through the normal pipeline: email and mail-server check, fit check, preview, draft.`,
      inputSchema: msS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = msS.parse(args);
        const ws = await wsOf(f.workspace);
        const m = await setMapsSource(userId, ws.id, { enabled: f.enabled, perDay: f.perDay });
        if (!m) throw new CrmError("This workspace has no mailbox connected.");
        await logActivity({ userId, workspaceId: ws.id, kind: "outreach_step", summary: `Google Maps leads ${m.enabled ? `on, ${m.perDay} a day` : "off"}`, source: "mcp" });
        return text(`Google Maps leads ${m.enabled ? `on: ${m.perDay} stores with an email a day` : "off"}.`);
      }),
  );
}

export const OUTREACH_TOOL_SCOPES: Record<string, "crm:read" | "crm:write" | "outreach:send"> = {
  outreach_drafts: "crm:read",
  outreach_send: "outreach:send",
  outreach_list: "crm:read",
  outreach_get: "crm:read",
  outreach_add: "crm:write",
  outreach_log: "crm:write",
  outreach_set_status: "crm:write",
  outreach_draft_set: "crm:write",
  outreach_draft_discard: "crm:write",
  outreach_opt_out: "crm:write",
  outreach_set_type: "crm:write",
  outreach_learning: "crm:read",
  outreach_lesson_add: "crm:write",
  outreach_lead_source_set: "crm:write",
};
