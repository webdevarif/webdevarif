import { findWorkItem, findWorkItemAnyUser, updateWorkItem } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { verifyMediaLink } from "@/lib/storage/media-link";
import { getObjectRange, isR2Configured, ownsProductionKey, productionKey, putObject } from "@/lib/storage/r2";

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

const MAX_FILM = 400 * 1024 * 1024;
const MAX_COVER = 10 * 1024 * 1024;

/**
 * POST ?item=<id>&kind=video|cover&exp=..&sig=.. (a "put" link from the MCP
 * tool item_media_upload_url) with the file as the body: an agent on another
 * machine attaches a finished film (or cover) to the item. Optional dur, w, h
 * for a film. Older files stay in storage; the item points at the new one.
 */
export async function POST(req: Request): Promise<Response> {
  if (!isR2Configured()) return bad("File storage is not set up.", 503);
  const u = new URL(req.url);
  const itemId = u.searchParams.get("item") ?? "";
  const kind = u.searchParams.get("kind") === "cover" ? "cover" : "video";
  if (!verifyMediaLink(itemId, kind, u.searchParams.get("exp"), u.searchParams.get("sig"), Date.now(), undefined, "put")) return bad("Link expired or not valid.", 403);
  const item = await findWorkItemAnyUser(itemId).catch(() => null);
  if (!item) return bad("Not found.", 404);
  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const okType = kind === "video" ? type === "video/mp4" : type === "image/png" || type === "image/jpeg";
  if (!okType) return bad(kind === "video" ? "Send the film as video/mp4." : "Send the cover as image/png or image/jpeg.", 415);
  const len = Number(req.headers.get("content-length") ?? 0);
  const max = kind === "video" ? MAX_FILM : MAX_COVER;
  if (len > max) return bad("File too large.", 413);
  const body = new Uint8Array(await req.arrayBuffer());
  if (!body.length || body.length > max) return bad(body.length ? "File too large." : "Empty file.", body.length ? 413 : 400);
  const ext = kind === "video" ? "mp4" : type === "image/png" ? "png" : "jpg";
  const key = productionKey(item.userId, item.id, `${kind === "video" ? "film" : "cover"}-${Date.now()}.${ext}`);
  await putObject(key, body, type);
  const p = (item.payload ?? {}) as { media?: Record<string, unknown> };
  const num = (k: string) => (u.searchParams.get(k) && Number.isFinite(Number(u.searchParams.get(k))) ? Number(u.searchParams.get(k)) : undefined);
  const media: Record<string, unknown> = { ...(p.media ?? {}), at: new Date().toISOString() };
  if (kind === "video") {
    media.videoKey = key;
    const d = num("dur"), w = num("w"), h = num("h");
    if (d !== undefined) media.durationS = d;
    if (w && h) media.vertical = h > w;
  } else media.coverKey = key;
  await updateWorkItem(item.userId, item.id, { payload: { ...p, media } });
  return Response.json({ ok: true, kind, bytes: body.length });
}
