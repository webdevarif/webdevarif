import { revalidatePath } from "next/cache";

import { findWorkspace } from "@kit/database";

import { requireUser } from "@/lib/auth/session";
import { CrmError, setWorkspaceIcon } from "@/lib/crm/service";
import {
  MAX_ICON_BYTES,
  buildWorkspaceIconKey,
  deleteObjects,
  getObject,
  isR2Configured,
  missingR2Keys,
  ownsWorkspaceIconKey,
  putObject,
} from "@/lib/storage/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * A workspace's icon (its logo), stored in the private R2 bucket.
 *
 * GET serves it to the signed-in owner only. The URL carries `?v=<key>` so the
 * browser may cache it for good: a new upload gets a new key, so a new URL.
 * POST replaces it (multipart `file`), DELETE clears it. SVG is refused on
 * purpose: it can carry script, and these bytes are served from our origin.
 */

const ICON_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];

// First bytes of each allowed format, so a renamed file cannot pass as an image.
function looksLikeImage(b: Uint8Array, type: string): boolean {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  switch (type) {
    case "image/png":
      return at(0, 0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return at(0, 0xff, 0xd8, 0xff);
    case "image/gif":
      return at(0, 0x47, 0x49, 0x46, 0x38);
    case "image/webp":
      return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
    case "image/avif":
      return at(4, 0x66, 0x74, 0x79, 0x70);
    default:
      return false;
  }
}

function bad(message: string, status: number): Response {
  return Response.json({ ok: false, error: message }, { status });
}

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx): Promise<Response> {
  const user = await requireUser();
  const { id } = await params;
  const ws = await findWorkspace(user.id, id);
  if (!ws?.iconKey || !ownsWorkspaceIconKey(user.id, ws.iconKey)) return new Response("Not found", { status: 404 });

  let object;
  try {
    object = await getObject(ws.iconKey);
  } catch (err) {
    console.error("[workspace-icon] read failed", err);
    return new Response("Could not read the icon", { status: 502 });
  }
  if (!object) return new Response("Icon is missing from storage", { status: 410 });

  return new Response(new Uint8Array(object.body), {
    status: 200,
    headers: {
      "Content-Type": ICON_TYPES.includes(object.contentType) ? object.contentType : "application/octet-stream",
      "Content-Length": String(object.body.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(req: Request, { params }: Ctx): Promise<Response> {
  const user = await requireUser();
  const { id } = await params;
  if (!isR2Configured()) {
    return bad(`Image storage is not set up on this server (missing ${missingR2Keys().join(", ")}).`, 503);
  }
  const ws = await findWorkspace(user.id, id);
  if (!ws) return bad("Workspace not found.", 404);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad("Expected a file upload.", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return bad("Choose an image first.", 400);
  if (file.size > MAX_ICON_BYTES) {
    return bad(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. Icons can be up to ${MAX_ICON_BYTES / 1024 / 1024} MB.`, 413);
  }
  if (!ICON_TYPES.includes(file.type)) return bad("Use a PNG, JPG, WebP, GIF or AVIF image.", 415);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeImage(bytes, file.type)) return bad("That file is not a real image.", 415);

  const key = buildWorkspaceIconKey(user.id, file.type);
  try {
    await putObject(key, bytes, file.type);
  } catch (err) {
    console.error("[workspace-icon] upload failed", err);
    return bad("Could not store the image. Try again.", 502);
  }

  try {
    const { previous } = await setWorkspaceIcon(user.id, ws.id, key, "manual");
    if (previous && previous !== key) await deleteObjects([previous]);
  } catch (err) {
    await deleteObjects([key]);
    return bad(err instanceof CrmError ? err.message : "Could not save the icon.", 500);
  }
  revalidatePath("/dashboard", "layout");
  return Response.json({ ok: true, url: iconUrl(ws.id, key) });
}

export async function DELETE(_req: Request, { params }: Ctx): Promise<Response> {
  const user = await requireUser();
  const { id } = await params;
  const ws = await findWorkspace(user.id, id);
  if (!ws) return bad("Workspace not found.", 404);
  if (!ws.iconKey) return Response.json({ ok: true });
  const { previous } = await setWorkspaceIcon(user.id, ws.id, null, "manual");
  if (previous) await deleteObjects([previous]);
  revalidatePath("/dashboard", "layout");
  return Response.json({ ok: true });
}

function iconUrl(id: string, key: string) {
  return `/api/workspaces/${id}/icon?v=${encodeURIComponent(key.split("/").pop() ?? "")}`;
}
