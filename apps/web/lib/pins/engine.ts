import "server-only";

import jpeg from "jpeg-js";
import { PNG } from "pngjs";

import { createWorkItem, findWorkspace, listWorkItems, logActivity, updateConnection, type ConnectionRow, type WorkItemRow } from "@kit/database";
import { env } from "@kit/shared/env";

import { pinterestAccess } from "@/lib/crm/connections";
import { composioBoards, composioCreateBoard, composioOf } from "@/lib/crm/pinterest-composio";
import { buildPostImageKey, isR2Configured, putObject } from "@/lib/storage/r2";

import { renderPalettePin } from "./palette-pin";
import { extractPalette, FONT_PAIRS, hexOf, pickTopics, pinCopy, upcomingSlots, type PaletteTopic } from "./palette-rules";

/**
 * Palette pin engine: keeps a Pinterest connection's queue filled for the
 * next `daysAhead` days at `times` (wall clock in `tz`). Each pin: one AI mood
 * photo (OpenRouter), five colours taken from it, a Google font pair, the
 * fixed Website Dorkar layout, copy written from that data. Runs from the
 * daily cron; spends at most `capUsd` a calendar month (UTC).
 * The settings live in the connection's `config.engine`.
 */

export type EngineConfig = {
  kind: "palette";
  enabled: boolean;
  times: string[];
  tz: string;
  daysAhead: number;
  capUsd: number;
  model: string;
  boardName: string;
  boardId?: string | null;
  /** Destination link for every pin; empty while only reach is being tested. */
  link?: string | null;
};

export const ENGINE_DEFAULTS: EngineConfig = {
  kind: "palette",
  enabled: false,
  times: ["08:30", "13:00", "20:30"],
  tz: "America/New_York",
  daysAhead: 7,
  capUsd: 5,
  model: "google/gemini-nano-banana-2.1",
  boardName: "Website Color Palettes",
  boardId: null,
  link: null,
};

export class EngineError extends Error {}

export const engineOf = (conn: ConnectionRow): EngineConfig | null => {
  const e = (conn.config as { engine?: Partial<EngineConfig> }).engine;
  return e ? { ...ENGINE_DEFAULTS, ...e } : null;
};

type EnginePayload = { kind: "palette"; topic: string; palette: string[]; fonts: string; model: string; cost: number };
const engineMeta = (it: WorkItemRow) => ((it.payload ?? {}) as { engine?: EnginePayload }).engine ?? null;

export async function saveEngine(conn: ConnectionRow, patch: Partial<EngineConfig>): Promise<EngineConfig> {
  const next = { ...ENGINE_DEFAULTS, ...(engineOf(conn) ?? {}), ...patch };
  if (!next.times.length || next.times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new EngineError("Times must look like 08:30.");
  if (next.times.length > 6) throw new EngineError("At most 6 pins a day.");
  if (next.daysAhead < 1 || next.daysAhead > 14) throw new EngineError("Plan 1 to 14 days ahead.");
  if (next.capUsd < 0 || next.capUsd > 50) throw new EngineError("Monthly cap must be $0-50.");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: next.tz });
  } catch {
    throw new EngineError(`Unknown time zone ${next.tz}.`);
  }
  if (next.link && !/^https:\/\/\S+$/.test(next.link)) throw new EngineError("The link must start with https://");
  await updateConnection(conn.id, { config: { ...(conn.config as object), engine: next } });
  return next;
}

// ─── Status ───────────────────────────────────────────────────────────

export type EngineStatus = {
  config: EngineConfig | null;
  queued: number;
  queuedUntil: string | null;
  openSlots: number;
  posted: number;
  failed: number;
  spentThisMonthUsd: number;
  lastMade: string | null;
};

async function engineItems(conn: ConnectionRow): Promise<WorkItemRow[]> {
  const all = await listWorkItems(conn.userId, { workspaceId: conn.workspaceId ?? undefined, channel: "pinterest", limit: 1000 });
  return all.filter((i) => i.connectionId === conn.id && engineMeta(i)?.kind === "palette");
}

const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export async function engineStatus(conn: ConnectionRow, now = new Date()): Promise<EngineStatus> {
  const cfg = engineOf(conn);
  const items = await engineItems(conn);
  const live = items.filter((i) => i.status !== "dropped");
  const queued = live.filter((i) => i.publishStatus === "scheduled" && i.scheduledAt && i.scheduledAt > now);
  const taken = new Set(live.filter((i) => i.publishStatus !== "failed" && i.scheduledAt).map((i) => i.scheduledAt!.toISOString()));
  const slots = cfg ? upcomingSlots(now, cfg.daysAhead, cfg.times, cfg.tz).filter((s) => !taken.has(s.toISOString())) : [];
  const ms = monthStart(now);
  return {
    config: cfg,
    queued: queued.length,
    queuedUntil: queued.map((i) => i.scheduledAt!.toISOString()).sort().at(-1) ?? null,
    openSlots: slots.length,
    posted: live.filter((i) => i.publishStatus === "published").length,
    failed: live.filter((i) => i.publishStatus === "failed").length,
    spentThisMonthUsd: Math.round(items.filter((i) => i.createdAt >= ms).reduce((a, i) => a + (engineMeta(i)?.cost ?? 0), 0) * 10000) / 10000,
    lastMade: items.map((i) => i.createdAt.toISOString()).sort().at(-1) ?? null,
  };
}

// ─── Pieces ───────────────────────────────────────────────────────────

const PROMPT = (scene: string) =>
  `Vertical 2:3 aesthetic lifestyle photo for a Pinterest mood board: ${scene}. Cohesive colour harmony, editorial, soft natural light, high quality. No text, no letters, no logos, no faces.`;

/** One mood photo from OpenRouter; returns the bytes and the charged cost. */
async function moodPhoto(model: string, scene: string): Promise<{ bytes: Uint8Array; contentType: string; cost: number }> {
  if (!env.OPENROUTER_API_KEY) throw new EngineError("OPENROUTER_API_KEY is not set on this server.");
  const res = await fetch(`${process.env.OPENROUTER_BASE || "https://openrouter.ai"}/api/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "webdevarif pin engine" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: PROMPT(scene) }], modalities: ["image", "text"], image_config: { aspect_ratio: "2:3" }, usage: { include: true } }),
    signal: AbortSignal.timeout(120_000),
  }).catch(() => null);
  if (!res) throw new EngineError("OpenRouter did not answer.");
  const d = (await res.json().catch(() => null)) as {
    choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[];
    usage?: { cost?: number };
    error?: { message?: string };
  } | null;
  const url = d?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!res.ok || !url) throw new EngineError(`OpenRouter: ${d?.error?.message?.slice(0, 160) ?? `HTTP ${res.status}, no image`}`);
  const m = url.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m) throw new EngineError("OpenRouter sent an image in an unknown form.");
  return { bytes: new Uint8Array(Buffer.from(m[2]!, "base64")), contentType: m[1]!, cost: Number(d?.usage?.cost ?? 0) };
}

function decode(bytes: Uint8Array, contentType: string): { data: Uint8Array; width: number; height: number } {
  if (contentType === "image/png") {
    const p = PNG.sync.read(Buffer.from(bytes));
    return { data: new Uint8Array(p.data), width: p.width, height: p.height };
  }
  if (contentType === "image/jpeg" || contentType === "image/jpg") {
    const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
    return { data: j.data, width: j.width, height: j.height };
  }
  throw new EngineError(`Cannot read ${contentType} photos.`);
}

const BOARD_DESCRIPTION = "Website color palettes and font pairings for small business websites, brand kits and Shopify stores.";

/** The engine's board: found by name, else created. */
async function ensureBoard(conn: ConnectionRow, cfg: EngineConfig): Promise<string> {
  if (cfg.boardId) return cfg.boardId;
  const via = composioOf(conn);
  if (via) {
    const found = (await composioBoards(via)).find((b) => b.name.trim().toLowerCase() === cfg.boardName.trim().toLowerCase());
    const id = found?.id ?? (await composioCreateBoard(via, cfg.boardName, BOARD_DESCRIPTION));
    await saveEngine(conn, { boardId: id });
    return id;
  }
  const a = await pinterestAccess(conn);
  const list = (await fetch(`${a.host}/v5/boards?page_size=100`, { headers: { Authorization: `Bearer ${a.token}` }, signal: AbortSignal.timeout(15_000) }).then((r) => r.json())) as {
    items?: { id: string; name: string }[];
  };
  let id = list.items?.find((b) => b.name.trim().toLowerCase() === cfg.boardName.trim().toLowerCase())?.id;
  if (!id) {
    const res = await fetch(`${a.host}/v5/boards`, {
      method: "POST",
      headers: { Authorization: `Bearer ${a.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: cfg.boardName, description: BOARD_DESCRIPTION, privacy: "PUBLIC" }),
      signal: AbortSignal.timeout(15_000),
    });
    const b = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !b.id) throw new EngineError(`Could not create the board: ${b.message ?? res.status}`);
    id = b.id;
  }
  await saveEngine(conn, { boardId: id });
  return id;
}

/** PNG from next/og to JPEG (about a tenth of the size: the grid and Pinterest upload load fast). */
export function pngToJpeg(png: Uint8Array, quality = 88): Uint8Array {
  const p = PNG.sync.read(Buffer.from(png));
  return new Uint8Array(jpeg.encode({ data: p.data, width: p.width, height: p.height }, quality).data);
}

/** One finished pin, stored in R2 and scheduled. */
async function makeOne(conn: ConnectionRow, cfg: EngineConfig, boardId: string, topic: PaletteTopic, at: Date) {
  const photo = await moodPhoto(cfg.model, topic.scene);
  const px = decode(photo.bytes, photo.contentType);
  const palette = extractPalette(px.data, px.width, px.height).map(hexOf);
  if (palette.length < 3) throw new EngineError(`${topic.key}: the photo gave only ${palette.length} colours.`);
  const fonts = FONT_PAIRS[topic.mood]!;
  const pin = pngToJpeg(await renderPalettePin(photo, topic, palette, fonts));
  const key = buildPostImageKey(conn.userId, "image/jpeg");
  await putObject(key, pin, "image/jpeg");
  const copy = pinCopy(topic, palette, fonts);
  const engine: EnginePayload = { kind: "palette", topic: topic.key, palette, fonts: `${fonts.heading} + ${fonts.body}`, model: cfg.model, cost: photo.cost };
  const item = await createWorkItem({
    userId: conn.userId,
    workspaceId: conn.workspaceId,
    title: copy.title.slice(0, 90),
    kind: "post",
    channel: "pinterest",
    connectionId: conn.id,
    payload: { title: copy.title, message: copy.description, altText: copy.altText, imageKey: key, boardId, ...(cfg.link ? { link: cfg.link } : {}), engine },
    scheduledAt: at,
    publishStatus: "scheduled",
    source: "system",
  });
  return { id: item.id, cost: photo.cost, topic: topic.key };
}

// ─── Run ──────────────────────────────────────────────────────────────

export type EngineRun = { made: number; failed: number; spentUsd: number; skipped: string | null; errors: string[]; items: { id: string; topic: string; at: string }[] };

/**
 * Fill the open slots (at most `max`). Stops before the monthly cap: a pin
 * is only started when the spend so far plus the average cost so far stays
 * under the cap.
 */
export async function runPaletteEngine(conn: ConnectionRow, opts: { max?: number; force?: boolean; now?: Date } = {}): Promise<EngineRun> {
  const now = opts.now ?? new Date();
  const cfg = engineOf(conn);
  const out: EngineRun = { made: 0, failed: 0, spentUsd: 0, skipped: null, errors: [], items: [] };
  if (!cfg || (!cfg.enabled && !opts.force)) return { ...out, skipped: "The engine is off for this account." };
  if (!isR2Configured()) return { ...out, skipped: "File storage is not set up." };
  const items = await engineItems(conn);
  const live = items.filter((i) => i.status !== "dropped");
  const taken = new Set(live.filter((i) => i.publishStatus !== "failed" && i.scheduledAt).map((i) => i.scheduledAt!.toISOString()));
  const slots = upcomingSlots(now, cfg.daysAhead, cfg.times, cfg.tz).filter((s) => !taken.has(s.toISOString())).slice(0, Math.max(0, Math.min(opts.max ?? 21, 30)));
  if (!slots.length) return { ...out, skipped: "The queue is already full." };
  const ms = monthStart(now);
  let spent = items.filter((i) => i.createdAt >= ms).reduce((a, i) => a + (engineMeta(i)?.cost ?? 0), 0);
  const costs = items.map((i) => engineMeta(i)?.cost ?? 0).filter((c) => c > 0);
  const avg = costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0.04;
  const recent = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((i) => engineMeta(i)!.topic);
  const topics = pickTopics(recent, slots.length);
  const boardId = await ensureBoard(conn, cfg);

  // three at a time: OpenRouter answers in ~8 s, the whole week takes about a minute
  for (let i = 0; i < slots.length; i += 3) {
    const batch = slots.slice(i, i + 3).map((at, j) => ({ at, topic: topics[i + j]! }));
    const allowed = batch.filter((_, j) => spent + avg * (j + 1) <= cfg.capUsd);
    if (allowed.length < batch.length) out.skipped = `Monthly cap of $${cfg.capUsd} reached ($${spent.toFixed(2)} spent).`;
    const res = await Promise.allSettled(allowed.map((b) => makeOne(conn, cfg, boardId, b.topic, b.at)));
    res.forEach((r, j) => {
      if (r.status === "fulfilled") {
        out.made += 1;
        spent += r.value.cost;
        out.spentUsd += r.value.cost;
        out.items.push({ id: r.value.id, topic: r.value.topic, at: allowed[j]!.at.toISOString() });
      } else {
        out.failed += 1;
        out.errors.push(String(r.reason instanceof Error ? r.reason.message : r.reason).slice(0, 200));
      }
    });
    if (allowed.length < batch.length) break;
  }
  out.spentUsd = Math.round(out.spentUsd * 10000) / 10000;
  if (out.made || out.failed) {
    const ws = conn.workspaceId ? await findWorkspace(conn.userId, conn.workspaceId) : null;
    await logActivity({
      userId: conn.userId,
      workspaceId: ws?.id ?? null,
      kind: "post_scheduled",
      summary: `Pin engine: ${out.made} palette pin${out.made === 1 ? "" : "s"} made and scheduled${out.failed ? `, ${out.failed} failed (${out.errors[0]})` : ""}; $${out.spentUsd.toFixed(3)} spent.`,
      source: "system",
    });
  }
  return out;
}
