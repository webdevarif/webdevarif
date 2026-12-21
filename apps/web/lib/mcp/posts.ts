import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { ApiKeyRow } from "@kit/database";

import { providerOf } from "@/lib/crm/channels";
import { ChannelError } from "@/lib/crm/connections";
import { channelsOfWorkspace, scheduleSocialPost } from "@/lib/crm/post-schedule";
import { CrmError } from "@/lib/crm/service";
import { MAX_POST_IMAGE_BYTES, buildPostImageKey, isR2Configured, putObject } from "@/lib/storage/r2";

/**
 * Scheduling social posts over MCP: list a workspace's connected accounts,
 * then schedule a post with an optional image. The server posts it at the
 * time (Dokploy tick `publish-due-posts`, every minute), so nothing has to
 * run on the owner's Mac. Needs crm:write for scheduling.
 */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): Text => ({ content: [{ type: "text", text: body }], ...(isError ? { isError: true } : {}) });
const guard = (key: ApiKeyRow, scope: "crm:read" | "crm:write") =>
  key.scopes.includes(scope) ? null : text(`Refused: this API key is missing the '${scope}' scope.`, true);
async function run(fn: () => Promise<Text>): Promise<Text> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CrmError || err instanceof ChannelError) return text(err.message, true);
    if (err instanceof z.ZodError) return text(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), true);
    throw err;
  }
}

const TYPES: Record<string, string> = { "/9j/": "image/jpeg", iVBO: "image/png", UklG: "image/webp" };

export function registerPostTools(server: Pick<McpServer, "registerTool">, key: ApiKeyRow): void {
  const userId = key.userId;

  const cS = z.object({ workspace: z.string().trim().min(1).describe("Workspace slug, name or id.") });
  server.registerTool(
    "list_channels",
    { title: "Connected social accounts", description: "The social accounts a workspace can post to (Facebook, LinkedIn, Pinterest, X...), with the connection id and what a post on each needs.", inputSchema: cS, annotations: { readOnlyHint: true } },
    async (args: unknown) =>
      guard(key, "crm:read") ??
      run(async () => {
        const { workspace } = cS.parse(args);
        const r = await channelsOfWorkspace(userId, workspace);
        if (!r) throw new CrmError(`No workspace "${workspace}".`);
        if (!r.connections.length) return text("No social accounts are connected to this workspace.");
        return text(
          r.connections
            .map((c) => {
              const p = providerOf(c.provider)!;
              const fields = p.postFields.map((f) => `${f.name}${f.required ? "*" : ""}${f.max ? `(max ${f.max})` : ""}`).join(", ");
              return `- ${p.name} · ${c.label} [${c.status}] ${p.publish === "api" ? "posts by itself" : "reminder only"}\n  connectionId: ${c.id}\n  fields: ${fields}`;
            })
            .join("\n"),
        );
      }),
  );

  const sS = z.object({
    connectionId: z.string().uuid().describe("From list_channels."),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Dhaka date, YYYY-MM-DD."),
    time: z.string().regex(/^\d{2}:\d{2}$/).describe("Dhaka time, HH:MM (24h)."),
    fields: z.record(z.string(), z.string()).describe("Post fields for that network, e.g. {message, link, hashtags} or Pinterest {title, message, link}. See list_channels."),
    imageBase64: z.string().max(12_000_000).optional().describe("Optional picture as base64 (PNG, JPEG or WebP, up to 8 MB). Not a data: URL."),
  });
  server.registerTool(
    "schedule_post",
    {
      title: "Schedule a social post",
      description:
        "Schedules one post on a connected account for a Dhaka date and time, with an optional image. The server publishes it by itself within a minute of that time. Pinterest needs an image; Facebook and LinkedIn take one. Returns the item id.",
      inputSchema: sS,
    },
    async (args: unknown) =>
      guard(key, "crm:write") ??
      run(async () => {
        const f = sS.parse(args);
        const payload: Record<string, string> = { ...f.fields };
        if (f.imageBase64) {
          const b64 = f.imageBase64.replace(/\s+/g, "");
          const type = TYPES[b64.slice(0, 4)];
          if (!type) throw new CrmError("The image is not a PNG, JPEG or WebP picture (send raw base64).");
          if (!isR2Configured()) throw new CrmError("File storage is not set up on this server.");
          const bytes = new Uint8Array(Buffer.from(b64, "base64"));
          if (bytes.length > MAX_POST_IMAGE_BYTES) throw new CrmError("That image is over 8 MB.");
          const k = buildPostImageKey(userId, type);
          await putObject(k, bytes, type);
          payload.imageKey = k;
        }
        const r = await scheduleSocialPost(userId, { connectionId: f.connectionId, day: f.day, time: f.time, payload }, "mcp");
        return text(`${r.message} ${r.title}\n  at ${f.day} ${f.time} Dhaka\n  id: ${r.id}`);
      }),
  );
}

export const POST_TOOL_SCOPES: Record<string, "crm:read" | "crm:write"> = {
  list_channels: "crm:read",
  schedule_post: "crm:write",
};
