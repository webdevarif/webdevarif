import "server-only";

import { ImageResponse } from "next/og";

import { BRAND_LOGOS } from "./brand-logos";
import { ChannelError } from "./connections";
import { buildPostImageKey, isR2Configured, putObject } from "@/lib/storage/r2";

/**
 * Post pictures made on the server (no Mac, no browser tab).
 *
 * Cloudflare Workers AI draws only the SCENE (FLUX.2 klein 9B, ~1,364 Neurons a
 * picture, so about 7 a day on the free 10,000-Neuron allowance). Diffusion
 * models cannot spell or draw a logo, so the CRM lays the real logo and the real
 * words over the scene itself: brand and spelling are the same every time.
 */

const MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
const SIZE = 1080;
const STYLE =
  " Flat modern marketing illustration, square composition, warm off-white background, a single orange accent colour. No text, no letters, no numbers, no logos, no people. Keep the subject centred and small enough that the top 22% and the bottom 18% of the picture stay empty plain background.";

export function aiImagesConfigured(): boolean {
  return Boolean(process.env.CF_ACCOUNT_ID && process.env.CF_AI_TOKEN);
}

export async function generateScene(prompt: string): Promise<Buffer> {
  if (!aiImagesConfigured()) throw new ChannelError("Image generation is not set up on this server (CF_ACCOUNT_ID, CF_AI_TOKEN).");
  const form = new FormData();
  form.set("prompt", prompt.trim() + STYLE);
  form.set("width", "1024");
  form.set("height", "1024");
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/ai/run/${MODEL}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.CF_AI_TOKEN}` },
    body: form,
    signal: AbortSignal.timeout(90_000),
  }).catch(() => null);
  if (!res) throw new ChannelError("The image service did not answer. Try again in a minute.");
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: { image?: string }; errors?: { message?: string }[] } | null;
  if (!res.ok || !body?.success || !body.result?.image) {
    const why = body?.errors?.[0]?.message ?? `HTTP ${res.status}`;
    throw new ChannelError(`The image service refused the request (${why.slice(0, 160)}). The free daily allowance may be used up; it renews at 00:00 UTC.`);
  }
  return Buffer.from(body.result.image, "base64");
}

export async function composePostImage(scene: Buffer, opts: { headline?: string; logo?: string | null }): Promise<Uint8Array> {
  const bg = `data:image/jpeg;base64,${scene.toString("base64")}`;
  const logo = opts.logo ? BRAND_LOGOS[opts.logo] : null;
  const headline = (opts.headline ?? "").trim();
  const img = new ImageResponse(
    (
      <div style={{ width: SIZE, height: SIZE, display: "flex", position: "relative", background: "#fff7f0" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={bg} width={SIZE} height={SIZE} style={{ position: "absolute", left: 0, top: 0, width: SIZE, height: SIZE, objectFit: "cover" }} alt="" />
        {headline ? (
          // Satori sizes a flex row by its unwrapped text, so a wrapped headline spilled out of the card:
          // the card is a column with a fixed width and the words sit in their own block.
          <div
            style={{
              position: "absolute",
              left: 48,
              top: 48,
              width: Math.min(800, Math.max(420, Math.round(headline.length * (headline.length > 24 ? 24.5 : 29)) + 70)),
              display: "flex",
              flexDirection: "column",
              padding: "22px 30px",
              background: "rgba(255,255,255,0.94)",
              borderLeft: "10px solid #F25812",
              borderRadius: 14,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", fontSize: headline.length > 24 ? 48 : 54, lineHeight: 1.15, color: "#1b1b1f", fontWeight: 600 }}>{headline}</div>
          </div>
        ) : null}
        {logo ? (
          <div
            style={{
              position: "absolute",
              left: 48,
              bottom: 48,
              display: "flex",
              alignItems: "center",
              padding: "12px 28px 12px 12px",
              background: "rgba(255,255,255,0.95)",
              borderRadius: 18,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo} width={84} height={84} style={{ borderRadius: 14 }} alt="" />
            <div style={{ display: "flex", marginLeft: 18, fontSize: 46, color: "#1b1b1f" }}>GoFitment</div>
          </div>
        ) : null}
      </div>
    ),
    { width: SIZE, height: SIZE },
  );
  return new Uint8Array(await img.arrayBuffer());
}

/** Generate, brand, store in private R2 and return the `imageKey` schedule_post takes. */
export async function makePostImage(userId: string, input: { prompt: string; headline?: string; logo?: string | null }): Promise<{ imageKey: string; bytes: number }> {
  if (!isR2Configured()) throw new ChannelError("File storage is not set up on this server.");
  const scene = await generateScene(input.prompt);
  const png = await composePostImage(scene, { headline: input.headline, logo: input.logo ?? null });
  const key = buildPostImageKey(userId, "image/png");
  await putObject(key, png, "image/png");
  return { imageKey: key, bytes: png.length };
}
