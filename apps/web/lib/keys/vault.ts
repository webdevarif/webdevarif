import "server-only";

import { deleteServiceKey, findServiceKeyRow, listApiKeys, listServiceKeys, recordServiceKeyTest, upsertServiceKey, type ServiceKeyPublic } from "@kit/database";

import { decryptSecret, encryptSecret, isEncryptionConfigured } from "@/lib/shopify/crypto";

import { checkServiceFields, hintOf, packSecret, serviceInfo, SERVICES, unpackSecret, type ServiceId } from "./services";

/**
 * Saving, testing and reading the owner's service keys. Plaintext keys
 * exist only inside these functions; callers get hints and test results.
 */

export class KeyError extends Error {}

export type TestResult = { ok: boolean; message: string; meta?: Record<string, unknown> };

const T = 20_000;

async function getJson(url: string, init: RequestInit = {}): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(T), cache: "no-store" });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return { status: res.status, body };
}

const errText = (body: unknown): string => {
  if (body && typeof body === "object") {
    const b = body as { error?: { message?: string } | string; message?: string };
    if (typeof b.error === "string") return b.error;
    if (b.error?.message) return b.error.message;
    if (b.message) return b.message;
  }
  return String(body).slice(0, 160);
};

// ─── One check per service: cheap, free calls that prove the key works ───

async function testAnthropic(v: Record<string, string>): Promise<TestResult> {
  const r = await getJson("https://api.anthropic.com/v1/models?limit=100", { headers: { "x-api-key": v.key!, "anthropic-version": "2023-06-01" } });
  if (r.status !== 200) return { ok: false, message: `Anthropic answered ${r.status}: ${errText(r.body)}` };
  const ids = ((r.body as { data?: { id: string }[] }).data ?? []).map((m) => m.id);
  return { ok: true, message: `Key works. ${ids.length} models available${ids[0] ? `, e.g. ${ids[0]}` : ""}.`, meta: { models: ids.slice(0, 12) } };
}

async function testGemini(v: Record<string, string>): Promise<TestResult> {
  // Header, not ?key=: the new AQ. keys are documented for x-goog-api-key, and it keeps the key out of URLs.
  const r = await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { headers: { "x-goog-api-key": v.key! } });
  if (r.status !== 200) return { ok: false, message: `Google answered ${r.status}: ${errText(r.body)}` };
  const names = ((r.body as { models?: { name: string }[] }).models ?? []).map((m) => m.name.replace(/^models\//, ""));
  const tts = names.filter((n) => /tts/i.test(n));
  return {
    ok: true,
    message: `Key works. ${names.length} models; voice models: ${tts.length ? tts.slice(0, 4).join(", ") : "none listed for this key"}.`,
    meta: { ttsModels: tts.slice(0, 8) },
  };
}

async function testOpenRouter(v: Record<string, string>): Promise<TestResult> {
  const h = { Authorization: `Bearer ${v.key}` };
  const r = await getJson("https://openrouter.ai/api/v1/key", { headers: h });
  if (r.status !== 200) return { ok: false, message: `OpenRouter answered ${r.status}: ${errText(r.body)}` };
  const c = await getJson("https://openrouter.ai/api/v1/credits", { headers: h }).catch(() => null);
  const d = (c?.status === 200 ? (c.body as { data?: { total_credits?: number; total_usage?: number } }).data : null) ?? null;
  const left = d && typeof d.total_credits === "number" && typeof d.total_usage === "number" ? d.total_credits - d.total_usage : null;
  return { ok: true, message: `Key works.${left !== null ? ` Balance about $${left.toFixed(2)}.` : ""}`, meta: left !== null ? { balanceUsd: Math.round(left * 100) / 100 } : {} };
}

/** Free call: the model list must include Whisper. */
async function testGroq(v: Record<string, string>): Promise<TestResult> {
  const r = await getJson("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${v.key}` } });
  if (r.status !== 200) return { ok: false, message: `Groq answered ${r.status}: ${errText(r.body)}` };
  const ids = ((r.body as { data?: { id: string }[] }).data ?? []).map((m) => m.id);
  const whisper = ids.filter((i) => /whisper/i.test(i));
  return whisper.length
    ? { ok: true, message: `Key works. Speech models: ${whisper.join(", ")}.`, meta: { models: whisper } }
    : { ok: false, message: "The key works, but no Whisper model is offered to this account." };
}

/** vidIQ is an MCP server: initialize, then the free balance tool. */
async function testVidiq(v: Record<string, string>): Promise<TestResult> {
  const url = "https://mcp.vidiq.com/mcp";
  const base = { Authorization: `Bearer ${v.key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  const rpc = async (body: object, session?: string) => {
    const res = await fetch(url, { method: "POST", headers: { ...base, ...(session ? { "Mcp-Session-Id": session } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(T) });
    const text = await res.text();
    const line = text.split("\n").find((l) => l.startsWith("data:"));
    let json: { result?: unknown; error?: { message?: string } } | null = null;
    try {
      json = JSON.parse(line ? line.slice(5) : text);
    } catch {
      /* not json */
    }
    return { status: res.status, session: res.headers.get("mcp-session-id") ?? session, json };
  };
  const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "webdevarif-crm", version: "1" } } });
  if (init.status !== 200 || !init.json?.result) return { ok: false, message: `vidIQ answered ${init.status}${init.json?.error?.message ? `: ${init.json.error.message}` : ""}.` };
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, init.session ?? undefined).catch(() => null);
  const bal = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "vidiq_balance", arguments: {} } }, init.session ?? undefined);
  const content = (bal.json?.result as { content?: { text?: string }[] } | undefined)?.content?.[0]?.text ?? "";
  const credits = content.match(/"?(?:balance|credits|remaining)"?\s*[:=]\s*(\d+)/i)?.[1];
  return { ok: true, message: `Key works.${credits ? ` ${credits} credits left.` : ""}`, meta: credits ? { credits: Number(credits) } : {} };
}

/** Modal: an authenticated lookup that creates our (empty) render app. Costs nothing. */
async function testModal(v: Record<string, string>): Promise<TestResult> {
  const { ModalClient } = await import("modal");
  const client = new ModalClient({ tokenId: v.tokenId, tokenSecret: v.tokenSecret, timeoutMs: T, maxRetries: 1, logLevel: "error" });
  try {
    const app = await client.apps.fromName("webdevarif-render", { createIfMissing: true });
    return { ok: true, message: `Token works. Render app ready (${app.appId}).`, meta: { appId: app.appId } };
  } catch (err) {
    return { ok: false, message: `Modal refused: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}` };
  } finally {
    (client as { close?: () => void }).close?.();
  }
}

/** Hermes: the server answers its health check, and its CRM API key has been used lately. */
async function testHermes(v: Record<string, string>, userId: string): Promise<TestResult> {
  const base = v.key!.replace(/\/+$/, "");
  const r = await getJson(`${base}/api/health`);
  const b = r.body as { ok?: boolean; version?: string };
  if (r.status !== 200 || !b?.ok) return { ok: false, message: `The server did not answer (${r.status}).` };
  const keys = (await listApiKeys(userId)).filter((k) => /hermes|agent|harness/i.test(k.name) && !/^hermes$/i.test(k.name.trim()) && !k.revokedAt);
  const last = keys.map((k) => k.lastUsedAt).filter((d): d is Date => !!d).sort((a, z) => z.getTime() - a.getTime())[0];
  const ago = last ? Math.round((Date.now() - last.getTime()) / 60000) : null;
  if (!keys.length) return { ok: false, message: `Server up (Hermes ${b.version}), but no active agent API key exists (name it with "Hermes", "agent" or "harness"), so it cannot reach the CRM.`, meta: { version: b.version } };
  return {
    ok: true,
    message: `Server up, Hermes ${b.version}. CRM key ${ago === null ? "not used yet" : ago < 90 ? `used ${ago} min ago` : `used ${Math.round(ago / 60)} h ago`}.`,
    meta: { version: b.version, lastUsedAt: last?.toISOString() ?? null },
  };
}

const TESTERS: Record<ServiceId, (v: Record<string, string>, userId: string) => Promise<TestResult>> = {
  hermes: testHermes,
  anthropic: testAnthropic,
  gemini: testGemini,
  openrouter: testOpenRouter,
  vidiq: testVidiq,
  modal: testModal,
  groq: testGroq,
};

// ─── Public API ───────────────────────────────────────────────────────

export async function serviceKeysOf(userId: string): Promise<ServiceKeyPublic[]> {
  return listServiceKeys(userId);
}

/** Decrypted values of a saved key, or null. Server-side callers only. */
export async function serviceValues(userId: string, service: ServiceId): Promise<Record<string, string> | null> {
  const info = serviceInfo(service);
  const row = await findServiceKeyRow(userId, service);
  if (!info || !row) return null;
  return unpackSecret(info, decryptSecret(row.secretEncrypted));
}

/** The single-part key for a service: the saved one, else the server env fallback. */
export async function serviceSecret(userId: string, service: ServiceId): Promise<string | null> {
  const v = await serviceValues(userId, service).catch(() => null);
  if (v?.key) return v.key;
  const env = serviceInfo(service)?.envFallback;
  return env ? (process.env[env] ?? null) : null;
}

export async function testServiceKey(userId: string, service: string): Promise<TestResult> {
  const info = serviceInfo(service);
  if (!info) throw new KeyError(`Unknown service ${service}.`);
  const values = await serviceValues(userId, info.id);
  if (!values) throw new KeyError(`No ${info.name} key saved yet.`);
  let result: TestResult;
  try {
    result = await TESTERS[info.id](values, userId);
  } catch (err) {
    result = { ok: false, message: `Could not reach ${info.name}: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}` };
  }
  await recordServiceKeyTest(userId, info.id, result);
  return result;
}

/** Check the shape, encrypt, save, then test right away. */
export async function saveServiceKey(userId: string, service: string, input: Record<string, unknown>): Promise<{ hint: string; test: TestResult }> {
  const info = serviceInfo(service);
  if (!info) throw new KeyError(`Unknown service ${service}.`);
  if (!isEncryptionConfigured()) throw new KeyError("Key storage is not set up on this server (encryption key missing).");
  const checked = checkServiceFields(info, input);
  if ("problem" in checked) throw new KeyError(checked.problem);
  const hint = hintOf(info, checked.values);
  await upsertServiceKey({ userId, service: info.id, secretEncrypted: encryptSecret(packSecret(info, checked.values)), hint });
  const test = await testServiceKey(userId, info.id);
  return { hint, test };
}

export async function removeServiceKey(userId: string, service: string): Promise<boolean> {
  if (!serviceInfo(service)) throw new KeyError(`Unknown service ${service}.`);
  return deleteServiceKey(userId, service);
}

export { SERVICES };
