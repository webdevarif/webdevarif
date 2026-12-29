/**
 * Palette pins, pure parts.
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/palette-pins.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { extractPalette, hexOf, PALETTE_TOPICS, pickTopics, pinCopy, FONT_PAIRS, upcomingSlots, zonedInstant } from "../lib/pins/palette-rules";

function img(blocks: [number, number, number, number][]) {
  // blocks: [r,g,b,share%] stacked as rows of a 100x100 picture
  const w = 100, h = 100, px = new Uint8Array(w * h * 4);
  let row = 0;
  for (const [r, g, b, share] of blocks) {
    const rows = share;
    for (let y = row; y < row + rows; y++) for (let x = 0; x < w; x++) px.set([r, g, b, 255], (y * w + x) * 4);
    row += rows;
  }
  return { px, w, h };
}

test("palette: lightest, darkest and the distinct accents, light to dark", () => {
  const { px, w, h } = img([[240, 232, 220, 40], [120, 160, 110, 20], [200, 90, 60, 15], [60, 45, 30, 20], [250, 250, 250, 5]]);
  const p = extractPalette(px, w, h).map(hexOf);
  assert.equal(p.length, 4, p.join(" "));
  assert.equal(p[0], "#F0E8DC", "near-white dropped, cream kept as lightest");
  assert.equal(p.at(-1), "#3C2D1E");
  assert.ok(p.includes("#C85A3C") && p.includes("#78A06E"));
});

test("palette: tiny specks under 0.6% are ignored; flat image gives one colour", () => {
  const { px, w, h } = img([[30, 60, 120, 100]]);
  px.set([255, 0, 0, 255], 0);
  assert.deepEqual(extractPalette(px, w, h).map(hexOf), ["#1E3C78"]);
});

test("topics: 105 topics, unique keys, every mood has fonts", () => {
  assert.equal(PALETTE_TOPICS.length, 105);
  assert.equal(new Set(PALETTE_TOPICS.map((t) => t.key)).size, 105);
  for (const t of PALETTE_TOPICS) assert.ok(FONT_PAIRS[t.mood], t.key);
});

test("pickTopics: no recent repeats, one per industry in a batch, stable", () => {
  const a = pickTopics([], 21);
  assert.equal(a.length, 21);
  assert.equal(new Set(a.map((t) => t.key.replace(/-\d+$/, ""))).size, 21);
  const b = pickTopics(a.map((t) => t.key), 21);
  assert.equal(b.filter((t) => a.some((x) => x.key === t.key)).length, 0);
  assert.deepEqual(pickTopics([], 5).map((t) => t.key), pickTopics([], 5).map((t) => t.key));
  // all used: still returns n, oldest first
  const all = PALETTE_TOPICS.map((t) => t.key);
  assert.equal(pickTopics(all, 3).length, 3);
});

test("pin copy fits Pinterest limits and names the real data", () => {
  const t = PALETTE_TOPICS[0]!;
  const c = pinCopy(t, ["#EEE5D9", "#A17B56"], FONT_PAIRS[t.mood]!);
  assert.ok(c.title.length <= 100 && c.description.length <= 500 && c.altText.length <= 500);
  assert.match(c.description, /#EEE5D9, #A17B56/);
  assert.match(c.description, /Playfair Display headings with Lato/);
});

test("slots: New York wall clock, DST aware, only future", () => {
  assert.equal(zonedInstant("2027-01-05", "08:30", "America/New_York").toISOString(), "2027-01-05T13:30:00.000Z");
  assert.equal(zonedInstant("2027-07-05", "08:30", "America/New_York").toISOString(), "2027-07-05T12:30:00.000Z");
  const now = new Date("2027-01-05T15:00:00Z"); // 10:00 in New York
  const s = upcomingSlots(now, 2, ["08:30", "13:00", "20:30"], "America/New_York");
  assert.deepEqual(s.map((d) => d.toISOString()), ["2027-01-05T18:00:00.000Z", "2027-01-06T01:30:00.000Z", "2027-01-06T13:30:00.000Z", "2027-01-06T18:00:00.000Z", "2027-01-07T01:30:00.000Z"]);
});
