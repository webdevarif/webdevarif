import "server-only";

import { createWorkItem, findConnection, findWorkspace, listConnections, logActivity, type ConnectionRow } from "@kit/database";

import { ownsPostImageKey } from "@/lib/storage/r2";

import { providerOf } from "./channels";
import { ChannelError } from "./connections";
import { dhakaInstant } from "./dates";

/**
 * Schedule one social post (or a reminder, for networks without an API).
 * Shared by the calendar composer and the MCP `schedule_post` tool, so both
 * apply the same checks: field limits, a time not in the past, an image that
 * belongs to the user.
 */
export async function scheduleSocialPost(
  userId: string,
  input: { connectionId: string; day: string; time: string; payload: Record<string, string> },
  source: "manual" | "mcp",
): Promise<{ id: string; message: string; title: string; scheduledAt: Date; conn: ConnectionRow }> {
  const { connectionId, day, time, payload } = input;
  const conn = await findConnection(userId, connectionId);
  if (!conn) throw new ChannelError("That account is no longer connected.");
  const p = providerOf(conn.provider);
  if (!p || p.group !== "social") throw new ChannelError("You can only post to social accounts.");

  const at = dhakaInstant(day, time);
  if (at.getTime() < Date.now() - 60_000) throw new ChannelError("That time has already passed. Pick a later time.");

  const clean: Record<string, string> = {};
  for (const f of p.postFields) {
    const v = (payload[f.name] ?? "").trim();
    if (f.required && !v && !(f.name === "imageUrl" && payload.imageKey)) throw new ChannelError(`${f.label} is required.`);
    if (f.max && v.length > f.max) throw new ChannelError(`${f.label} is longer than ${f.max} characters.`);
    if (f.type === "url" && v && !/^https?:\/\/\S+$/i.test(v)) throw new ChannelError(`${f.label} must be a full link starting with https://`);
    if (v) clean[f.name] = v;
  }
  const imageKey = (payload.imageKey ?? "").trim();
  if (imageKey) {
    if (!ownsPostImageKey(userId, imageKey)) throw new ChannelError("That image is not yours. Upload it again.");
    clean.imageKey = imageKey;
  }
  if (p.id === "pinterest" && !clean.imageUrl && !clean.imageKey) throw new ChannelError("A pin needs an image. Drop one in or paste a link.");
  // Pinterest through Composio: the board (category) picked for this pin.
  const boardId = (payload.boardId ?? "").trim();
  if (p.id === "pinterest" && boardId) {
    const boards = ((conn.config as { composio?: { boards?: { id: string }[] } }).composio?.boards ?? []).map((b) => b.id);
    if (!boards.includes(boardId)) throw new ChannelError("That board is not on this Pinterest account. Refresh the boards and pick again.");
    clean.boardId = boardId;
  }

  const headline = (clean.title ?? clean.message ?? `${p.name} post`).replace(/\s+/g, " ").slice(0, 90);
  const item = await createWorkItem({
    userId,
    workspaceId: conn.workspaceId,
    title: headline,
    kind: p.itemKind,
    channel: p.id,
    connectionId: conn.id,
    payload: clean,
    scheduledAt: at,
    publishStatus: p.publish === "api" ? "scheduled" : "manual",
    externalUrl: p.publish === "manual" && clean.link ? clean.link : null,
    source,
  });
  await logActivity({
    userId,
    workspaceId: conn.workspaceId,
    itemId: item.id,
    kind: "post_scheduled",
    summary: `${p.publish === "api" ? "Scheduled" : "Planned"} ${p.name} post: ${headline}`,
    source: source === "mcp" ? "mcp" : "manual",
  });
  return { id: item.id, message: p.publish === "api" ? `Scheduled on ${conn.label}.` : `Added as a reminder for ${conn.label}.`, title: headline, scheduledAt: at, conn };
}

export async function channelsOfWorkspace(userId: string, workspaceRef: string) {
  const ws = await findWorkspace(userId, workspaceRef);
  if (!ws) return null;
  const all = await listConnections(userId, { workspaceId: ws.id });
  return { ws, connections: all.filter((c) => providerOf(c.provider)?.group === "social") };
}
