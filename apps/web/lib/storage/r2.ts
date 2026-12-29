import "server-only";

import { randomUUID } from "node:crypto";

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/**
 * Cloudflare R2 — where task screenshots live.
 *
 * R2 speaks the S3 API, so this is the standard S3 client pointed at the
 * account endpoint. The bucket stays PRIVATE: nothing here ever mints a
 * public URL. Attachments reach the browser through an authenticated proxy
 * route, so a client's before/after screenshots cannot leak by URL guess.
 *
 * Every function tolerates missing configuration and says so, rather than
 * throwing at import time — the rest of the Client Tracker has to keep
 * working on a deployment that has not set R2 up yet.
 */

export const R2_ENV_KEYS = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
] as const;

export function isR2Configured(): boolean {
  return R2_ENV_KEYS.every((k) => Boolean(process.env[k]));
}

/** Names the env vars that are still missing, for a useful error message. */
export function missingR2Keys(): string[] {
  return R2_ENV_KEYS.filter((k) => !process.env[k]);
}

let cached: S3Client | null = null;

function client(): S3Client {
  if (cached) return cached;
  if (!isR2Configured()) {
    throw new Error(
      `R2 is not configured. Set ${missingR2Keys().join(", ")} in apps/web/.env.`,
    );
  }
  cached = new S3Client({
    // R2 has no regions, but the SDK requires one.
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  });
  return cached;
}

function bucket(): string {
  return process.env.R2_BUCKET!;
}

/**
 * Optional prefix in front of every object key, set only on non-live
 * deployments (staging uses `staging/`) so test uploads in a shared bucket
 * stay apart and can be removed by prefix. Keys stored in the database never
 * include it.
 */
function objectKey(key: string): string {
  return `${process.env.R2_KEY_PREFIX ?? ""}${key}`;
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "application/pdf": "pdf",
};

export const ALLOWED_ATTACHMENT_TYPES = Object.keys(EXT_BY_TYPE);

/** 10 MB — a generous full-page screenshot, small enough to proxy safely. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/**
 * Object key for a task attachment.
 *
 * Prefixed by user then task so the bucket stays browsable and a whole
 * task's files can be listed or removed by prefix. The random segment means
 * two uploads of `screenshot.png` never collide.
 */
export function buildTaskAttachmentKey(
  userId: string,
  taskId: string,
  contentType: string,
): string {
  const ext = EXT_BY_TYPE[contentType] ?? "bin";
  return `tasks/${userId}/${taskId}/${randomUUID()}.${ext}`;
}

/** Images only — the editor embeds these inline, so a PDF makes no sense. */
export const ALLOWED_IMAGE_TYPES = ALLOWED_ATTACHMENT_TYPES.filter((t) =>
  t.startsWith("image/"),
);

/** Where the editor's inline image lives. */
export const EDITOR_KEY_PREFIX = "editor";

/**
 * Object key for an image dropped into a task note.
 *
 * Deliberately keyed by user rather than by task: the editor can be open on
 * a task that has not been created yet, so there is no task id to key on.
 * The user segment is what the serving route checks, so the prefix is also
 * the access rule.
 */
export function buildEditorImageKey(
  userId: string,
  contentType: string,
): string {
  const ext = EXT_BY_TYPE[contentType] ?? "bin";
  return `${EDITOR_KEY_PREFIX}/${userId}/${randomUUID()}.${ext}`;
}

/** Images attached to scheduled posts; keyed by user, read back at publish time. */
export const POST_IMAGE_PREFIX = "post-images";
export const MAX_POST_IMAGE_BYTES = 8 * 1024 * 1024;

export function buildPostImageKey(userId: string, contentType: string): string {
  const ext = EXT_BY_TYPE[contentType] ?? "bin";
  return `${POST_IMAGE_PREFIX}/${userId}/${randomUUID()}.${ext}`;
}

export function ownsPostImageKey(userId: string, key: string): boolean {
  if (!key || key.includes("..")) return false;
  return key.startsWith(`${POST_IMAGE_PREFIX}/${userId}/`);
}

/** Where workspace icons live; keyed by user like editor images. */
export const WORKSPACE_ICON_PREFIX = "workspace-icons";

/** Icons are small: 2 MB is plenty for a 512px logo. */
export const MAX_ICON_BYTES = 2 * 1024 * 1024;

export function buildWorkspaceIconKey(userId: string, contentType: string): string {
  const ext = EXT_BY_TYPE[contentType] ?? "bin";
  return `${WORKSPACE_ICON_PREFIX}/${userId}/${randomUUID()}.${ext}`;
}

export function ownsWorkspaceIconKey(userId: string, key: string): boolean {
  if (!key || key.includes("..")) return false;
  return key.startsWith(`${WORKSPACE_ICON_PREFIX}/${userId}/`);
}

/**
 * Is this key one that `userId` is allowed to read?
 *
 * The whole access model for editor images is this string comparison, so it
 * refuses traversal segments outright rather than trusting R2 to treat
 * `..` as a literal.
 */
export function ownsEditorKey(userId: string, key: string): boolean {
  if (!key || key.includes("..")) return false;
  return key.startsWith(`${EDITOR_KEY_PREFIX}/${userId}/`);
}

export async function putObject(
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<void> {
  await client().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: objectKey(key),
      Body: body,
      ContentType: contentType,
    }),
  );
}

export type FetchedObject = {
  body: Uint8Array;
  contentType: string;
};

/** Read an object back. Returns null when the key is gone from the bucket. */
export async function getObject(key: string): Promise<FetchedObject | null> {
  try {
    const res = await client().send(
      new GetObjectCommand({ Bucket: bucket(), Key: objectKey(key) }),
    );
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    return {
      body: bytes,
      contentType: res.ContentType ?? "application/octet-stream",
    };
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === "NoSuchKey" || name === "NotFound") return null;
    throw err;
  }
}

export type RangedObject = { body: ReadableStream; contentType: string; length: number; total: number; range: string | null };

/** Stream an object, honouring an HTTP Range header (video players seek with it). Null when gone. */
export async function getObjectRange(key: string, range: string | null): Promise<RangedObject | null> {
  try {
    const res = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: objectKey(key), ...(range ? { Range: range } : {}) }));
    if (!res.Body) return null;
    const total = res.ContentRange ? Number(res.ContentRange.split("/")[1]) : Number(res.ContentLength ?? 0);
    return {
      body: res.Body.transformToWebStream() as ReadableStream,
      contentType: res.ContentType ?? "application/octet-stream",
      length: Number(res.ContentLength ?? 0),
      total,
      range: res.ContentRange ?? null,
    };
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === "NoSuchKey" || name === "NotFound") return null;
    throw err;
  }
}

/** Finished films and covers of a work item (Videos in production). Never public. */
export const PRODUCTION_PREFIX = "production";
export const productionKey = (userId: string, itemId: string, name: string) => `${PRODUCTION_PREFIX}/${userId}/${itemId}/${name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
export const ownsProductionKey = (userId: string, key: string) => !!key && !key.includes("..") && key.startsWith(`${PRODUCTION_PREFIX}/${userId}/`);

/**
 * Remove objects. Best-effort by design: the database row is the record of
 * truth, and a key left behind in the bucket is cheaper than a delete that
 * fails halfway and leaves a row pointing at nothing.
 */
export async function deleteObjects(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  if (!isR2Configured()) return;
  try {
    await client().send(
      new DeleteObjectsCommand({
        Bucket: bucket(),
        Delete: { Objects: keys.map((k) => ({ Key: objectKey(k) })), Quiet: true },
      }),
    );
  } catch {
    // Swallowed on purpose — see the note above. The row is already gone.
  }
}
