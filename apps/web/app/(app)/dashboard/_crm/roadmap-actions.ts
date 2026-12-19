"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { RELEASE_ENVS, editChapter, editTask, importChangelog, roadmapScope, setReleaseEnv } from "@/lib/crm/roadmap";
import { CrmError } from "@/lib/crm/service";

type Result = { ok: boolean; message: string; created?: string[]; skipped?: string[] };

const fail = (err: unknown): Result => ({ ok: false, message: err instanceof CrmError ? err.message : "Something went wrong. Try again." });

/** Preview (dryRun) or import CHANGELOG.md text into the release log. Never changes existing releases. */
export async function importChangelogAction(slug: string, text: string, dryRun: boolean, track?: string): Promise<Result> {
  const user = await requireUser();
  try {
    if (text.trim().length < 20) return { ok: false, message: "Paste the CHANGELOG.md text first." };
    const { ws, scope } = await roadmapScope(user.id, slug);
    const r = await importChangelog(user.id, ws, scope, text, { dryRun, track: track || undefined, source: "manual" });
    if (!dryRun) revalidatePath(`/dashboard/workspaces/${ws.slug}/roadmap`);
    return {
      ok: true,
      message: dryRun ? `${r.created.length} new, ${r.skipped.length} already there.` : r.created.length ? `Imported ${r.created.length} release(s).` : "Nothing new to import.",
      created: r.created,
      skipped: r.skipped,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function setReleaseEnvAction(slug: string, releaseId: string, env: string): Promise<Result> {
  const user = await requireUser();
  try {
    if (!(RELEASE_ENVS as string[]).includes(env)) return { ok: false, message: "Unknown status." };
    const { ws, scope } = await roadmapScope(user.id, slug);
    const r = await setReleaseEnv(user.id, ws, scope, releaseId, env as never, undefined, "manual");
    revalidatePath(`/dashboard/workspaces/${ws.slug}/roadmap`);
    return { ok: true, message: `${r.version} is now ${env.replace("_", " ")}.` };
  } catch (err) {
    return fail(err);
  }
}

/** Tick a chapter task done or back to pending from the Chapters tab. */
export async function toggleRoadmapTaskAction(slug: string, chapterId: string, taskId: string, done: boolean): Promise<Result> {
  const user = await requireUser();
  try {
    const { ws, scope } = await roadmapScope(user.id, slug);
    const r = await editTask(user.id, ws, scope, chapterId, taskId, { status: done ? "done" : "pending" }, "manual");
    revalidatePath(`/dashboard/workspaces/${ws.slug}/roadmap`);
    return { ok: true, message: done ? `Done: ${r.task.title}` : `Reopened: ${r.task.title}` };
  } catch (err) {
    return fail(err);
  }
}

/** Move or resize a chapter bar on the timeline. The server asks for a reason when a passed date moves. */
export async function moveChapterAction(slug: string, chapterId: string, start: string, end: string, reason?: string): Promise<Result> {
  const user = await requireUser();
  try {
    const { ws, scope } = await roadmapScope(user.id, slug);
    const r = await editChapter(user.id, ws, scope, chapterId, { plannedStart: start, plannedEnd: end, reason: reason?.trim() || undefined }, "manual");
    revalidatePath(`/dashboard/workspaces/${ws.slug}/roadmap`);
    return { ok: true, message: `${r.code ?? r.title}: ${start} to ${end}` };
  } catch (err) {
    return fail(err);
  }
}
