import { findBlogImage } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { ownsBlogImageKey } from "@/lib/crm/blog";
import { verifyBlogImageLink } from "@/lib/storage/media-link";
import { getObjectRange, isR2Configured } from "@/lib/storage/r2";

export const runtime = "nodejs";

/**
 * GET ?id=<picture id> streams a blog picture from the private bucket: to its
 * owner with a session (the Blog page), or to an agent with a signed one-hour
 * link from blog_image_list (the worker puts the file in the site).
 */
const bad = (error: string, status: number) => Response.json({ ok: false, error }, { status });

export async function GET(req: Request): Promise<Response> {
  if (!isR2Configured()) return bad("File storage is not set up.", 503);
  const u = new URL(req.url);
  const id = u.searchParams.get("id") ?? "";
  const signed = u.searchParams.has("sig");
  if (signed && !verifyBlogImageLink(id, u.searchParams.get("exp"), u.searchParams.get("sig"))) return bad("Link expired or not valid.", 403);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return bad("Not found.", 404);
  const userId = signed ? null : (await requireUser()).id;
  const img = await findBlogImage(id).catch(() => null);
  if (!img || (userId && img.userId !== userId) || !ownsBlogImageKey(img.userId, img.r2Key)) return bad("Not found.", 404);
  const obj = await getObjectRange(img.r2Key, null);
  if (!obj) return bad("Not found.", 404);
  return new Response(obj.body, {
    status: 200,
    headers: { "Content-Type": img.contentType, "Content-Length": String(obj.length), "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
