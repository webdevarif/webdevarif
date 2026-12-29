import { findWorkItem, findWorkItemAnyUser } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { verifyMediaLink } from "@/lib/storage/media-link";
import { getObjectRange, isR2Configured, ownsProductionKey } from "@/lib/storage/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET ?item=<id>&kind=video|cover streams a work item's finished film or
 * cover from the private bucket to its owner (Range requests work, so the
 * player can seek). Keys live in item.payload.media.
 */
const bad = (error: string, status: number) => Response.json({ ok: false, error }, { status });

export async function GET(req: Request): Promise<Response> {
  if (!isR2Configured()) return bad("File storage is not set up.", 503);
  const u = new URL(req.url);
  const itemId = u.searchParams.get("item") ?? "";
  const kind = u.searchParams.get("kind") === "cover" ? "cover" : "video";
  // Agents (reviewers on other machines) come with a signed, expiring link instead of a session.
  const signed = u.searchParams.has("sig");
  if (signed && !verifyMediaLink(itemId, kind, u.searchParams.get("exp"), u.searchParams.get("sig"))) return bad("Link expired or not valid.", 403);
  const userId = signed ? null : (await requireUser()).id;
  const item = await (userId ? findWorkItem(userId, itemId) : findWorkItemAnyUser(itemId)).catch(() => null);
  const user = { id: item?.userId ?? "" };
  const media = (item?.payload as { media?: { videoKey?: string; coverKey?: string } } | null)?.media;
  const key = kind === "cover" ? media?.coverKey : media?.videoKey;
  if (!item || !key || !ownsProductionKey(user.id, key)) return bad("Not found.", 404);
  const obj = await getObjectRange(key, req.headers.get("range"));
  if (!obj) return bad("Not found.", 404);
  const headers: Record<string, string> = {
    "Content-Type": obj.contentType,
    "Content-Length": String(obj.length),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
  if (obj.range) headers["Content-Range"] = obj.range;
  return new Response(obj.body, { status: obj.range ? 206 : 200, headers });
}
