import { requireUser } from "@/lib/auth/session";
import {
  MAX_POST_IMAGE_BYTES,
  buildPostImageKey,
  getObject,
  isR2Configured,
  missingR2Keys,
  ownsPostImageKey,
  putObject,
} from "@/lib/storage/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Images for scheduled posts, kept in the private R2 bucket. POST takes a
 * multipart `file` and returns its key; GET ?key= shows it to its owner (the
 * composer preview). At publish time the server reads the bytes from R2 and
 * hands them to the network, so the bucket never needs a public URL.
 */

const TYPES = ["image/png", "image/jpeg", "image/webp"];

function looksLikeImage(b: Uint8Array, type: string): boolean {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  if (type === "image/png") return at(0, 0x89, 0x50, 0x4e, 0x47);
  if (type === "image/jpeg") return at(0, 0xff, 0xd8, 0xff);
  if (type === "image/webp") return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
  return false;
}

const bad = (error: string, status: number) => Response.json({ ok: false, error }, { status });

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser();
  if (!isR2Configured()) return bad(`File storage is not set up (${missingR2Keys().join(", ")}).`, 503);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return bad("Choose an image first.", 400);
  if (!TYPES.includes(file.type)) return bad("Use a PNG, JPG or WebP image.", 415);
  if (file.size > MAX_POST_IMAGE_BYTES) return bad("That image is over 8 MB.", 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeImage(bytes, file.type)) return bad("That file is not a real image.", 415);
  const key = buildPostImageKey(user.id, file.type);
  await putObject(key, bytes, file.type);
  return Response.json({ ok: true, key });
}

export async function GET(req: Request): Promise<Response> {
  const user = await requireUser();
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!ownsPostImageKey(user.id, key)) return bad("Not found.", 404);
  const obj = await getObject(key);
  if (!obj) return bad("Not found.", 404);
  return new Response(Buffer.from(obj.body), {
    headers: { "Content-Type": obj.contentType, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
