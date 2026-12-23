"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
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
import { ChannelError, composioGmailLink, listAccounts, publishItem, recheckConnection, verifyAccount, type AccountOption } from "@/lib/crm/connections";
import { scheduleSocialPost } from "@/lib/crm/post-schedule";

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
    const parsed = postInput.parse(input);
    const r = await scheduleSocialPost(user.id, parsed, "manual");
    const ws = await findWorkspace(user.id, r.conn.workspaceId);
    refresh(ws?.slug);
    return { ok: true, message: r.message, data: { id: r.id } };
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

/** One-click Gmail: a Composio sign-in link that returns to our close-the-popup page. */
export async function composioGmailLinkAction(workspaceId: string): Promise<Result<{ url: string }>> {
  const user = await requireUser();
  try {
    await ownWorkspace(user.id, workspaceId);
    const r = await composioGmailLink();
    return { ok: true, message: "", data: r };
  } catch (err) {
    return fail(err);
  }
}
