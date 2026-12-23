import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { createOutreach, findWorkspace, getOutreachById, listOutreachEvents, listOutreachPage, logActivity, type ApiKeyRow, type OutreachTrackerRow } from "@kit/database";

import { EVENT_KINDS, PROSPECT_STATUSES, STATUS_LABEL, logProspectEvent, setProspectStatus, who } from "@/lib/crm/outreach";
import { CrmError } from "@/lib/crm/service";
import { sendProspect } from "@/lib/outreach/send";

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

const line = (r: OutreachTrackerRow) =>
  `- ${who(r)} [${STATUS_LABEL[r.status] ?? r.status}]${r.contactEmail ? ` · ${r.contactEmail}` : ""}${r.nextFollowUpAt ? ` · follow up ${r.nextFollowUpAt.toISOString().slice(0, 10)}` : ""}\n  id: ${r.id}`;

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
        return text(
          [
            line(row),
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
  });
  server.registerTool(
    "outreach_add",
    { title: "Add a prospect", description: "Adds a prospect as To contact. An existing prospect with the same email in that workspace is returned unchanged.", inputSchema: aS },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const { workspace, ...v } = aS.parse(args);
        if (!v.companyName && !v.contactName && !v.contactEmail) throw new CrmError("Give at least a company, a name or an email.");
        const ws = workspace ? await findWorkspace(userId, workspace) : null;
        if (workspace && !ws) throw new CrmError(`No workspace "${workspace}".`);
        if (v.contactEmail) {
          const same = await listOutreachPage(userId, { scope: ws?.id ?? null, q: v.contactEmail, limit: 5 });
          const hit = same.rows.find((r) => r.contactEmail?.toLowerCase() === v.contactEmail!.toLowerCase());
          if (hit) return text(`Already there: ${line(hit)}`);
        }
        const row = await createOutreach({ userId, workspaceId: ws?.id ?? null, ...v, status: "draft", companyName: v.companyName ?? null });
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
    { title: "Email drafts waiting", description: "Prospects with an AI email draft waiting to be sent (approved first, then by fit score): subject, fit and any check problems.", inputSchema: dS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const f = dS.parse(args);
        const ws = await findWorkspace(userId, f.workspace);
        if (!ws) throw new CrmError(`No workspace "${f.workspace}".`);
        const r = await listOutreachPage(userId, { scope: ws.id, stage: "approved", sort: "recent", limit: f.limit, offset: 0 });
        const d = await listOutreachPage(userId, { scope: ws.id, stage: "drafted", sort: "recent", limit: f.limit, offset: 0 });
        const rows = [...r.rows, ...d.rows].slice(0, f.limit);
        if (!rows.length) return text("No drafts waiting.");
        return text(
          rows
            .map((p) => {
              const ld = (p.leadData ?? {}) as { fit?: { fit?: string; score?: number }; draft?: { subject?: string; problems?: string[] } };
              return `${line(p)}\n  stage: ${p.leadStage} · fit: ${ld.fit?.fit ?? "?"} ${ld.fit?.score ?? ""} · subject: ${ld.draft?.subject ?? "-"}${ld.draft?.problems?.length ? ` · problems: ${ld.draft.problems.join("; ")}` : ""}`;
            })
            .join("\n"),
        );
      }),
  );

  const xS = z.object({ id: z.string().uuid().describe("Prospect id from outreach_drafts.") });
  server.registerTool(
    "outreach_send",
    {
      title: "Send one outreach email",
      description:
        "Sends this prospect's draft now from its workspace's connected mailbox. Refused when the draft has problems, the address was used before, the store opted out, or the workspace's daily limit is reached. Needs the outreach:send scope.",
      inputSchema: xS,
    },
    async (args: unknown) =>
      guard(key, "outreach:send") ??
      run(async () => {
        const f = xS.parse(args);
        const r = await sendProspect(userId, f.id, "mcp");
        return text(r.message, !r.ok);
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
};
