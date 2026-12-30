"use server";

import { revalidatePath } from "next/cache";

import { findWorkspace, listConnections, setIdeaStatus } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { parseNiches } from "@/lib/crm/channel-growth";
import { ROLES, resolveCompetitors, tagVideo, updateChannelProfile, type Role } from "@/lib/crm/channel-plan";
import { disconnectAnalytics, scanCompetitors, syncAnalytics, translateApply, translateDraft } from "@/lib/crm/youtube-analytics";
import { GoogleError } from "@/lib/crm/google";
import { setIconFromUrl } from "@/lib/crm/workspace-icon";
import { CrmError } from "@/lib/crm/service";

type FormState = { ok: boolean; message: string } | null;

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/** The channel plan form on a YouTube workspace's Analytics tab. */
export async function saveChannelPlanAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const ws = await findWorkspace(user.id, str(fd, "workspaceId"));
    if (!ws) return { ok: false, message: "Workspace not found." };
    const role = str(fd, "role");
    if (!(ROLES as readonly string[]).includes(role)) return { ok: false, message: "Pick a role." };
    const day = str(fd, "phoneVerifiedOn");
    const comps = await resolveCompetitors(user.id, str(fd, "competitors").split(/[\n,]+/)).catch((e: unknown) => {
      if (str(fd, "competitors")) throw e;
      return { ok: [], failed: [] as string[] };
    });
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, message: "The verification date must be a date." };
    await updateChannelProfile(
      user.id,
      ws,
      {
        role: role as Role,
        audience: str(fd, "audience") || null,
        language: str(fd, "language") || null,
        promise: str(fd, "promise") || null,
        microNiches: parseNiches(str(fd, "microNiches")),
        competitors: comps.ok,
        phoneLabel: str(fd, "phoneLabel") || null,
        phoneVerifiedOn: day || null,
        notes: str(fd, "notes") || null,
        cadence: {
          reelsPerWeek: Math.max(0, Math.min(21, Math.round(Number(str(fd, "reelsPerWeek")) || 0))),
          longPerWeek: Math.max(0, Math.min(7, Math.round(Number(str(fd, "longPerWeek")) || 0))),
          ...(/^\d{2}:\d{2}$/.test(str(fd, "reelTime")) ? { reelTime: str(fd, "reelTime") } : {}),
          ...(/^\d{2}:\d{2}$/.test(str(fd, "longTime")) ? { longTime: str(fd, "longTime") } : {}),
        },
      },
      "manual",
    );
    revalidatePath(`/dashboard/workspaces/${ws.slug}`, "layout");
    revalidatePath("/dashboard");
    return comps.failed.length
      ? { ok: true, message: `Plan saved. Could not find: ${comps.failed.join(", ")}.` }
      : { ok: true, message: "Channel plan saved." };
  } catch (err) {
    return { ok: false, message: err instanceof CrmError ? err.message : "Could not save the plan." };
  }
}

/** One video's micro-niche, from the select in the video list. */
export async function tagVideoAction(workspaceId: string, videoId: string, microNiche: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  try {
    const ws = await findWorkspace(user.id, workspaceId);
    if (!ws) return { ok: false, message: "Workspace not found." };
    await tagVideo(user.id, ws, videoId, microNiche || null, "owner");
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    return { ok: true, message: microNiche ? "Micro-niche set." : "Tag cleared." };
  } catch (err) {
    return { ok: false, message: err instanceof CrmError ? err.message : "Could not tag the video." };
  }
}

type Res = { ok: boolean; message: string };
const fail = (err: unknown, fallback: string): Res => ({ ok: false, message: err instanceof CrmError || err instanceof GoogleError ? err.message : fallback });

async function wsOf(workspaceId: string) {
  const user = await requireUser();
  const ws = await findWorkspace(user.id, workspaceId);
  if (!ws) throw new CrmError("Workspace not found.");
  return { user, ws };
}

export async function ideaStatusAction(workspaceId: string, id: string, status: "saved" | "used" | "dismissed" | "new"): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    const ok = await setIdeaStatus(user.id, ws.id, id, status);
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    return ok ? { ok: true, message: status === "saved" ? "Idea saved." : status === "used" ? "Marked as made." : status === "dismissed" ? "Idea dismissed." : "Idea back in the list." } : { ok: false, message: "Idea not found." };
  } catch (err) {
    return fail(err, "Could not change the idea.");
  }
}

export async function scanNowAction(workspaceId: string): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    const r = await scanCompetitors(user.id, ws);
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    if (!r.scanned) return { ok: false, message: "Add competitor channels to the plan first." };
    return { ok: !r.errors.length || r.newIdeas > 0, message: `Scanned ${r.scanned} channel(s): ${r.newIdeas} new idea(s).${r.errors.length ? ` ${r.errors.length} failed: ${r.errors[0]}` : ""}` };
  } catch (err) {
    return fail(err, "Could not scan the competitors.");
  }
}

export async function syncAnalyticsAction(workspaceId: string): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    const conn = (await listConnections(user.id, { workspaceId: ws.id })).find((c) => c.provider === "youtube");
    if (!conn) return { ok: false, message: "No YouTube channel on this workspace." };
    const r = await syncAnalytics(conn);
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    return r.ok ? { ok: true, message: `Analytics updated for ${r.videos} video(s).` } : { ok: false, message: r.error };
  } catch (err) {
    return fail(err, "Could not update the analytics.");
  }
}

export async function disconnectAnalyticsAction(workspaceId: string): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    await disconnectAnalytics(user.id, ws);
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    return { ok: true, message: "YouTube Analytics disconnected. Remove the app at myaccount.google.com/permissions to revoke it fully." };
  } catch (err) {
    return fail(err, "Could not disconnect.");
  }
}

export type DraftRes = Res & { drafts?: Record<string, { title: string; description: string; warning?: string }>; original?: { title: string; language: string | null }; existing?: string[] };

export async function translateDraftAction(workspaceId: string, videoId: string, languages: string[]): Promise<DraftRes> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    const langs = languages.filter((l) => /^[a-z]{2,3}$/.test(l)).slice(0, 8);
    if (!langs.length) return { ok: false, message: "Pick at least one language." };
    const r = await translateDraft(user.id, ws, videoId, langs);
    return { ok: true, message: "Drafts ready. Check them, then write them to YouTube.", drafts: r.drafts, original: r.original, existing: r.existing };
  } catch (err) {
    return fail(err, "Could not draft the translations.");
  }
}

export async function translateApplyAction(workspaceId: string, videoId: string, translations: Record<string, { title: string; description: string }>): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    const r = await translateApply(user.id, ws, videoId, translations, "manual");
    return { ok: true, message: `Written to YouTube: ${r.written.join(", ")}.` };
  } catch (err) {
    return fail(err, "Could not write the translations.");
  }
}

/** Workspace icon from a public image link (e.g. the connected account's profile picture). */
export async function iconFromUrlAction(workspaceId: string, url: string): Promise<Res> {
  try {
    const { user, ws } = await wsOf(workspaceId);
    await setIconFromUrl(user.id, ws, url, "manual");
    revalidatePath("/dashboard", "layout");
    return { ok: true, message: "Workspace icon updated." };
  } catch (err) {
    return fail(err, "Could not set the icon.");
  }
}
