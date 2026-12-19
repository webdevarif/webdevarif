"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  createWorkItem,
  deleteConnection,
  findConnection,
  findWorkItem,
  findWorkspace,
  logActivity,
  updateWorkItem,
  upsertConnection,
} from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { providerOf, type ProviderId, type PublicConnection } from "@/lib/crm/channels";
import { ChannelError, listAccounts, publishItem, recheckConnection, verifyAccount, type AccountOption } from "@/lib/crm/connections";
import { dhakaInstant } from "@/lib/crm/dates";
import { ownsPostImageKey } from "@/lib/storage/r2";

/**
 * Connect accounts and schedule posts. Called from client dialogs, so every
 * action returns a plain { ok, message } instead of throwing; tokens arrive
 * in `fields`, are used or encrypted here, and are never sent back.
 */

type Result<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; message: string };

function fail(err: unknown): { ok: false; message: string } {
  if (err instanceof ChannelError) return { ok: false, message: err.message };
  if (err instanceof z.ZodError) return { ok: false, message: err.issues.map((i) => i.message).join(" · ") };
  console.error("[channels]", err);
  return { ok: false, message: "Something went wrong. Try again." };
}

function refresh(slug?: string) {
  revalidatePath("/dashboard", "layout");
  if (slug) revalidatePath(`/dashboard/workspaces/${slug}`, "layout");
}

async function ownWorkspace(userId: string, workspaceId: string) {
  const ws = await findWorkspace(userId, workspaceId);
  if (!ws) throw new ChannelError("Workspace not found.");
  return ws;
}

export async function listAccountsAction(
  workspaceId: string,
  provider: ProviderId,
  fields: Record<string, string>,
): Promise<Result<AccountOption[] | null>> {
  const user = await requireUser();
  try {
    await ownWorkspace(user.id, workspaceId);
    if (!providerOf(provider)) throw new ChannelError("Unknown network.");
    const options = await listAccounts(user.id, provider, fields);
    return { ok: true, message: options ? `${options.length} found` : "", data: options };
  } catch (err) {
    return fail(err);
  }
}

export async function connectAction(
  workspaceId: string,
  provider: ProviderId,
  fields: Record<string, string>,
  selectedId: string | null,
): Promise<Result<PublicConnection>> {
  const user = await requireUser();
  try {
    const ws = await ownWorkspace(user.id, workspaceId);
    const p = providerOf(provider);
    if (!p) throw new ChannelError("Unknown network.");
    const v = await verifyAccount(user.id, provider, fields, selectedId);
    const row = await upsertConnection({
      userId: user.id,
      workspaceId: ws.id,
      provider,
      label: v.label,
      externalId: v.externalId,
      config: v.config,
      secret: v.secret,
      status: "connected",
      lastCheckedAt: new Date(),
    });
    await logActivity({
      userId: user.id,
      workspaceId: ws.id,
      kind: "channel_connected",
      summary: `Connected ${p.name}: ${v.label}`,
      source: "manual",
    });
    refresh(ws.slug);
    return {
      ok: true,
      message: `${p.name} connected: ${v.label}`,
      data: {
        id: row.id,
        workspaceId: row.workspaceId,
        provider,
        label: row.label,
        externalId: row.externalId,
        status: row.status,
        lastError: null,
        config: row.config,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function testConnectionAction(id: string): Promise<Result> {
  const user = await requireUser();
  const conn = await findConnection(user.id, id);
  if (!conn) return { ok: false, message: "Connection not found." };
  const r = await recheckConnection(conn);
  refresh();
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.message };
}

export async function disconnectAction(id: string): Promise<Result> {
  const user = await requireUser();
  const conn = await findConnection(user.id, id);
  if (!conn) return { ok: false, message: "Connection not found." };
  await deleteConnection(user.id, id);
  await logActivity({
    userId: user.id,
    workspaceId: conn.workspaceId,
    kind: "channel_removed",
    summary: `Disconnected ${providerOf(conn.provider)?.name ?? conn.provider}: ${conn.label}`,
    source: "manual",
  });
  refresh();
  return { ok: true, message: "Disconnected." };
}

const postInput = z.object({
  connectionId: z.string().uuid(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a day."),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time."),
  payload: z.record(z.string(), z.string()),
});

/** Schedule a post (or a reminder, for networks without an API). */
export async function schedulePostAction(input: z.input<typeof postInput>): Promise<Result<{ id: string }>> {
  const user = await requireUser();
  try {
    const { connectionId, day, time, payload } = postInput.parse(input);
    const conn = await findConnection(user.id, connectionId);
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
      if (!ownsPostImageKey(user.id, imageKey)) throw new ChannelError("That image is not yours. Upload it again.");
      clean.imageKey = imageKey;
    }
    if (p.id === "pinterest" && !clean.imageUrl && !clean.imageKey) throw new ChannelError("A pin needs an image. Drop one in or paste a link.");

    const headline = (clean.title ?? clean.message ?? `${p.name} post`).replace(/\s+/g, " ").slice(0, 90);
    const item = await createWorkItem({
      userId: user.id,
      workspaceId: conn.workspaceId,
      title: headline,
      kind: p.itemKind,
      channel: p.id,
      connectionId: conn.id,
      payload: clean,
      scheduledAt: at,
      publishStatus: p.publish === "api" ? "scheduled" : "manual",
      externalUrl: p.publish === "manual" && clean.link ? clean.link : null,
      source: "manual",
    });
    await logActivity({
      userId: user.id,
      workspaceId: conn.workspaceId,
      itemId: item.id,
      kind: "post_scheduled",
      summary: `${p.publish === "api" ? "Scheduled" : "Planned"} ${p.name} post: ${headline}`,
      source: "manual",
    });
    const ws = await findWorkspace(user.id, conn.workspaceId);
    refresh(ws?.slug);
    return {
      ok: true,
      message: p.publish === "api" ? `Scheduled on ${conn.label}.` : `Added as a reminder for ${conn.label}.`,
      data: { id: item.id },
    };
  } catch (err) {
    return fail(err);
  }
}

/** Publish a scheduled post right away (also retries a failed one). */
export async function publishNowAction(itemId: string): Promise<Result> {
  const user = await requireUser();
  const item = await findWorkItem(user.id, itemId);
  if (!item || !item.connectionId) return { ok: false, message: "Post not found." };
  if (item.publishStatus === "published") return { ok: false, message: "Already posted." };
  const r = await publishItem(item);
  refresh();
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.message };
}

/** For reminder-only networks: you posted it yourself. */
export async function markPostedAction(itemId: string, url?: string): Promise<Result> {
  const user = await requireUser();
  const item = await findWorkItem(user.id, itemId);
  if (!item) return { ok: false, message: "Post not found." };
  const clean = url && /^https?:\/\/\S+$/i.test(url) ? url : item.externalUrl;
  await updateWorkItem(user.id, item.id, {
    publishStatus: "published",
    publishedAt: new Date(),
    status: "done",
    completedAt: new Date(),
    externalUrl: clean,
  });
  await logActivity({
    userId: user.id,
    workspaceId: item.workspaceId,
    itemId: item.id,
    kind: "post_published",
    summary: `Posted: ${item.title}`,
    source: "manual",
  });
  refresh();
  return { ok: true, message: "Marked as posted." };
}

/** Cancel a post that has not gone out yet. */
export async function cancelPostAction(itemId: string): Promise<Result> {
  const user = await requireUser();
  const item = await findWorkItem(user.id, itemId);
  if (!item) return { ok: false, message: "Post not found." };
  if (item.publishStatus === "published") return { ok: false, message: "It is already posted." };
  await updateWorkItem(user.id, item.id, { publishStatus: null, status: "dropped" });
  await logActivity({
    userId: user.id,
    workspaceId: item.workspaceId,
    itemId: item.id,
    kind: "item_dropped",
    summary: `Cancelled post: ${item.title}`,
    source: "manual",
  });
  refresh();
  return { ok: true, message: "Cancelled." };
}
