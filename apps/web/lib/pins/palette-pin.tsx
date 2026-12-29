import "server-only";

import { ImageResponse } from "next/og";

import type { FontPair, PaletteTopic } from "./palette-rules";
import { WD_LOGO } from "./wd-logo";

/**
 * The Website Dorkar palette pin, 1000x1500: mood photo on top with a
 * "WEBSITE COLOR PALETTE" chip, the topic in the heading font, five swatches
 * with hex codes, a font-pair card and the dark WD brand strip. Same layout
 * every time, so the pins read as ours.
 */

const W = 1000;
const H = 1500;
const CREAM = "#FAF7F2";

const fontCache = new Map<string, ArrayBuffer>();

/** A static TTF from Google Fonts (the CSS API answers TTF to a non-browser client). */
async function googleFont(family: string, weight: number): Promise<ArrayBuffer> {
  const id = `${family}:${weight}`;
  const hit = fontCache.get(id);
  if (hit) return hit;
  const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@${weight}`, {
    signal: AbortSignal.timeout(15_000),
  }).then((r) => r.text());
  const url = css.match(/src: url\(([^)]+)\) format\('(?:truetype|opentype)'\)/)?.[1];
  if (!url) throw new Error(`No TTF for ${family} ${weight}`);
  const buf = await fetch(url, { signal: AbortSignal.timeout(20_000) }).then((r) => r.arrayBuffer());
  fontCache.set(id, buf);
  return buf;
}

const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 200;
};

export async function renderPalettePin(photo: { bytes: Uint8Array; contentType: string }, topic: PaletteTopic, palette: string[], fonts: FontPair): Promise<Uint8Array> {
  const [head, body, bodyBold] = await Promise.all([
    googleFont(fonts.heading, fonts.headingWeight),
    googleFont(fonts.body, fonts.bodyWeight),
    googleFont(fonts.body, 600).catch(() => null),
  ]);
  const dark = palette.at(-1) ?? "#1d1b18";
  const accent = palette.find((c, i) => i > 0 && i < palette.length - 1 && !isLight(c)) ?? dark;
  const src = `data:${photo.contentType};base64,${Buffer.from(photo.bytes).toString("base64")}`;
  const sw = Math.floor((W - 100 - 4 * 18) / 5);
  const titleSize = topic.title.length > 22 ? 62 : 76;

  const img = new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", background: CREAM, fontFamily: "Body" }}>
        <div style={{ width: W, height: 760, display: "flex", position: "relative" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} width={W} height={760} style={{ width: W, height: 760, objectFit: "cover" }} alt="" />
          <div style={{ position: "absolute", left: 40, top: 40, display: "flex", padding: "12px 22px", borderRadius: 999, background: CREAM, color: dark, fontSize: 24, fontFamily: "BodyBold", letterSpacing: 2 }}>
            WEBSITE COLOR PALETTE
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "36px 50px 0" }}>
          <div style={{ display: "flex", fontFamily: "Head", fontSize: titleSize, color: dark, lineHeight: 1.05 }}>{topic.title}</div>
          <div style={{ display: "flex", marginTop: 12, fontSize: 30, color: "#6e6860" }}>colours + font pairing for your website</div>
        </div>
        <div style={{ display: "flex", padding: "40px 50px 0", gap: 18 }}>
          {palette.map((c) => (
            <div key={c} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: sw }}>
              <div style={{ width: sw, height: sw, borderRadius: 18, background: c, border: isLight(c) ? "2px solid #E1DCD4" : "none" }} />
              <div style={{ display: "flex", marginTop: 12, fontSize: 24, color: "#46423c" }}>{c}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "36px 50px 0", padding: "22px 30px", borderRadius: 18, background: "#ffffff", border: "2px solid #E6E1D9" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontFamily: "Head", fontSize: 46, color: dark }}>{fonts.heading}</div>
            <div style={{ display: "flex", marginTop: 8, fontSize: 28, color: "#5a554e" }}>{`${fonts.body}  ·  body text that is easy to read`}</div>
          </div>
          <div style={{ display: "flex", fontFamily: "Head", fontSize: 64, color: accent }}>Aa</div>
        </div>
        <div style={{ display: "flex", flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 80, background: dark, color: CREAM, fontSize: 30, fontFamily: "BodyBold", letterSpacing: 1 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={WD_LOGO} width={48} height={48} style={{ width: 48, height: 48, borderRadius: 24, marginRight: 16, border: `2px solid ${CREAM}` }} alt="" />
          websitedorkar
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: "Head", data: head, weight: 400, style: "normal" },
        { name: "Body", data: body, weight: 400, style: "normal" },
        { name: "BodyBold", data: bodyBold ?? body, weight: 400, style: "normal" },
      ],
    },
  );
  return new Uint8Array(await img.arrayBuffer());
}
