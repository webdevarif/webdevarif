import "server-only";

import { listConnections, listVideosAwaitingPublic } from "@kit/database";

import { logActivity } from "@kit/database";

import { editItem, tickStep } from "./service";
import { decryptSecretSafe, fetchVideoStatus, videoIdOf } from "./youtube";

/**
 * Notices by itself when a scheduled YouTube video went public.
 *
 * Verified against the real API (2026-12-19, video EF0_CYmXwFY, private and
 * scheduled): videos.list with only an API key answers `items: []` for a video
 * that is private, scheduled or unlisted-by-someone-else. It lists the video
 * only once it is public, with status.privacyStatus "public". So "empty" means
 * "not public yet" and a hit means "public". A wrong id looks the same as
 * "not public yet", which is why only items with a stored id are checked.
 *
 * One quota unit per waiting video per run.
 */

export type PublicCheck = { checked: number; wentPublic: number; waiting: number; failed: number };

export async function checkWentPublic(now = new Date()): Promise<PublicCheck> {
  const out: PublicCheck = { checked: 0, wentPublic: 0, waiting: 0, failed: 0 };
  const items = await listVideosAwaitingPublic(now);
  const keyCache = new Map<string, string | null>();
  for (const it of items) {
    const vid = videoIdOf(it.externalId, it.externalUrl);
    if (!vid) continue;
    out.checked += 1;
    try {
      let key = keyCache.get(`${it.userId}:${it.workspaceId}`);
      if (key === undefined) {
        const conns = it.workspaceId ? await listConnections(it.userId, { workspaceId: it.workspaceId }) : [];
        const yt = conns.find((c) => c.provider === "youtube");
        key = yt?.secret ? decryptSecretSafe(yt.secret) : null;
        keyCache.set(`${it.userId}:${it.workspaceId}`, key);
      }
      if (!key) {
        out.failed += 1;
        continue;
      }
      const v = await fetchVideoStatus(key, vid);
      if (!v || v.privacyStatus !== "public") {
        out.waiting += 1;
        continue;
      }
      const at = v.publishedAt ?? now;
      await editItem(it.userId, it.id, { publishStatus: "published", publishedAt: at.toISOString(), externalId: vid }, "api");
      if (it.template) {
        await tickStep(it.userId, it.id, "H4", { done: true, note: `public per YouTube Data API ${at.toISOString().slice(0, 16)}Z` }, "auto").catch((e) => console.error("[auto-public] H4", e instanceof Error ? e.message : e));
      }
      await logActivity({ userId: it.userId, workspaceId: it.workspaceId, itemId: it.id, kind: "video_public", summary: `Went public: ${it.title}`, source: "system" });
      out.wentPublic += 1;
    } catch (err) {
      console.error("[auto-public]", it.id, err instanceof Error ? err.message : err);
      out.failed += 1;
    }
  }
  return out;
}
