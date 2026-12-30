import "server-only";

import { serviceSecret } from "@/lib/keys/vault";
import { CrmError } from "@/lib/crm/service";

/** Speech to text through Groq (Whisper large-v3), with the owner's key from Connections & keys. The key never leaves the server. */
export type Transcript = {
  text: string;
  language: string | null;
  durationSec: number | null;
  words: [string, number, number][];
  segments: { start: number; end: number; text: string }[];
};

export const STT_MODELS = ["whisper-large-v3", "whisper-large-v3-turbo"] as const;
export const STT_MAX_BYTES = 24 * 1024 * 1024; // Groq's free tier takes files up to 25 MB

export async function speechToText(
  userId: string,
  audio: Uint8Array,
  opts: { filename: string; language?: string; prompt?: string; model?: (typeof STT_MODELS)[number] },
): Promise<Transcript> {
  const key = await serviceSecret(userId, "groq");
  if (!key) throw new CrmError("No Groq key: add it in Connections & keys (Groq, speech to text).");
  if (audio.length > STT_MAX_BYTES) throw new CrmError("The audio is over 24 MB; send it as mp3/ogg at 64 kbps or split it.");
  const form = new FormData();
  form.append("file", new Blob([audio as unknown as BlobPart]), opts.filename);
  form.append("model", opts.model ?? "whisper-large-v3");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  form.append("temperature", "0");
  if (opts.language) form.append("language", opts.language);
  if (opts.prompt) form.append("prompt", opts.prompt.slice(0, 800));
  let res: Response;
  try {
    res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    throw new CrmError("Could not reach Groq. Try again.");
  }
  const body = (await res.json().catch(() => ({}))) as {
    text?: string;
    language?: string;
    duration?: number;
    words?: { word: string; start: number; end: number }[];
    segments?: { start: number; end: number; text: string }[];
    error?: { message?: string };
  };
  if (res.status === 429) throw new CrmError(`Groq's free limit is used up for now: ${body.error?.message?.slice(0, 160) ?? "try later"}`);
  if (!res.ok) throw new CrmError(`Groq answered ${res.status}: ${body.error?.message?.slice(0, 200) ?? "no detail"}`);
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  return {
    text: body.text ?? "",
    language: body.language ?? null,
    durationSec: body.duration ?? null,
    words: (body.words ?? []).map((w) => [w.word.trim(), r3(w.start), r3(w.end)]),
    segments: (body.segments ?? []).map((s) => ({ start: r3(s.start), end: r3(s.end), text: s.text.trim() })),
  };
}
