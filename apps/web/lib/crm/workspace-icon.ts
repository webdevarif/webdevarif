import "server-only";

import type { WorkspaceRow } from "@kit/database";

import { MAX_ICON_BYTES, buildWorkspaceIconKey, deleteObjects, isR2Configured, putObject } from "@/lib/storage/r2";

import { CrmError, setWorkspaceIcon } from "./service";

/**
 * Set a workspace's icon from a public image link (e.g. a Pinterest or
 * YouTube profile picture). Same rules as an upload: PNG/JPG/WebP/GIF/AVIF
 * only (checked on the bytes, not the header), at most 2 MB, https only,
 * no IP or local hosts.
 */

export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return "image/avif";
  return null;
}

export function iconUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Give a full image link starting with https://";
  }
  if (u.protocol !== "https:") return "Only https image links are allowed.";
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return "That host is not allowed.";
  return null;
}

export async function setIconFromUrl(userId: string, ws: WorkspaceRow, url: string, source: "manual" | "mcp"): Promise<{ bytes: number; type: string }> {
  const bad = iconUrlProblem(url);
  if (bad) throw new CrmError(bad);
  if (!isR2Configured()) throw new CrmError("Image storage is not set up on this server.");
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "follow", headers: { Accept: "image/*" }, cache: "no-store" });
  } catch {
    throw new CrmError("Could not download that image.");
  }
  if (!res.ok) throw new CrmError(`The image link answered ${res.status}.`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_ICON_BYTES) throw new CrmError("That image is over 2 MB.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_ICON_BYTES) throw new CrmError("That image is over 2 MB.");
  const type = sniffImage(bytes);
  if (!type) throw new CrmError("That link is not a PNG, JPG, WebP, GIF or AVIF image.");
  const key = buildWorkspaceIconKey(userId, type);
  await putObject(key, bytes, type);
  try {
    const { previous } = await setWorkspaceIcon(userId, ws.id, key, source);
    if (previous && previous !== key) await deleteObjects([previous]);
  } catch (err) {
    await deleteObjects([key]);
    throw err;
  }
  return { bytes: bytes.length, type };
}
