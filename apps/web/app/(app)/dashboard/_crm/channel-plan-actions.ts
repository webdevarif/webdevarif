"use server";

import { revalidatePath } from "next/cache";

import { findWorkspace } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { parseNiches } from "@/lib/crm/channel-growth";
import { ROLES, tagVideo, updateChannelProfile, type Role } from "@/lib/crm/channel-plan";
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
        phoneLabel: str(fd, "phoneLabel") || null,
        phoneVerifiedOn: day || null,
        notes: str(fd, "notes") || null,
      },
      "manual",
    );
    revalidatePath(`/dashboard/workspaces/${ws.slug}/analytics`);
    return { ok: true, message: "Channel plan saved." };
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
