/**
 * YouTube research tools (pure).
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/youtube-tools.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { checkTitle, expandQueries, jaccard, mergeSuggestions, outliers, parseChannelFeed, parseSuggest, wikiDay, wikiTrend, NOT_A_TOPIC } from "../lib/youtube-tools/rules";

test("autocomplete JSONP parses", () => {
  const body = 'window.google.ac.h(["why are eggs",[["why are eggs good for you",0,[512]],["why are eggs white",0,[512]]],{"k":1,"q":"x"}])';
  assert.deepEqual(parseSuggest(body), ["why are eggs good for you", "why are eggs white"]);
  assert.deepEqual(parseSuggest("garbage"), []);
  assert.deepEqual(parseSuggest('["q",["a","b"]]'), ["a", "b"], "plain JSON form too");
});

test("expansions are capped and unique", () => {
  assert.deepEqual(expandQueries(" egg  prices ", "none"), ["egg prices"]);
  assert.equal(expandQueries("egg prices", "letters").length, 27);
  assert.equal(expandQueries("egg prices", "both").length, 33);
  assert.equal(expandQueries("egg prices", "both", 10).length, 10);
  assert.ok(expandQueries("egg prices", "questions").includes("why egg prices"));
});

test("merged suggestions rank by how many expansions found them", () => {
  const m = mergeSuggestions(
    [
      { query: "eggs", items: ["eggs price", "eggs recipe", "eggs"] },
      { query: "eggs p", items: ["Eggs price", "eggs prices 2026"] },
    ],
    "eggs",
  );
  assert.equal(m[0]!.phrase, "eggs price");
  assert.equal(m[0]!.hits, 2);
  assert.ok(!m.some((x) => x.phrase === "eggs"), "the seed itself is dropped");
});

test("channel feed parses entries, views and entities", () => {
  const xml = `<feed><title>Sticker Price Stories</title><entry><yt:videoId>abcDEF12345</yt:videoId><title>Why &amp; how: $5 eggs</title><link rel="alternate" href="https://www.youtube.com/watch?v=abcDEF12345"/><published>2026-12-27T15:00:00+00:00</published><media:group><media:community><media:statistics views="29"/></media:community></media:group></entry><entry><yt:videoId>zzzzzzzzzzz</yt:videoId><title>Two</title><published>2026-12-20T15:00:00+00:00</published></entry></feed>`;
  const f = parseChannelFeed(xml);
  assert.equal(f.channel, "Sticker Price Stories");
  assert.equal(f.entries.length, 2);
  assert.equal(f.entries[0]!.title, "Why & how: $5 eggs");
  assert.equal(f.entries[0]!.views, 29);
  assert.equal(f.entries[1]!.views, null);
  assert.equal(f.entries[1]!.link, "https://www.youtube.com/watch?v=zzzzzzzzzzz");
});

test("wikipedia trend: last 7 days against the 28 before", () => {
  const pts = Array.from({ length: 35 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, views: i < 28 ? 100 : 300 }));
  const t = wikiTrend(pts);
  assert.equal(t.last7, 300);
  assert.equal(t.prev28, 100);
  assert.equal(t.ratio, 3);
  assert.equal(t.peak!.views, 300);
  assert.equal(wikiTrend(pts.slice(-5)).ratio, null, "no baseline yet");
  assert.equal(wikiDay("2026120100"), "2026-12-01");
  assert.ok(NOT_A_TOPIC.test("Main_Page") && NOT_A_TOPIC.test("Special:Search") && !NOT_A_TOPIC.test("Shrinkflation"));
});

test("title check", () => {
  const good = checkTitle("Why Eggs Cost $6 Now (And Who Gets the Money)", { keyword: "eggs", previous: ["The Real Price of a Big Mac"] });
  assert.equal(good.score, 100, JSON.stringify(good.checks.filter((c) => !c.ok)));
  const bad = checkTitle("NASA SHOCKED!!! You Won't Believe What They FOUND In The Deep Ocean Today 😱 Wow", { keyword: "ocean", previous: ["NASA shocked by what they found in the deep ocean"] });
  const failed = bad.checks.filter((c) => !c.ok).map((c) => c.id);
  for (const id of ["length", "caps", "bait", "emoji", "keyword", "fresh"]) assert.ok(failed.includes(id), id);
  assert.ok(bad.score < 40);
  assert.ok(checkTitle("x".repeat(101)).checks.find((c) => c.id === "max")!.ok === false);
  assert.ok(checkTitle("দুশ্চিন্তা থেকে আশ্রয়ের দোয়া | সহীহ বুখারী ৬৩৬৯").checks.find((c) => c.id === "concrete")!.ok, "Bangla digits count");
});

test("jaccard ignores case and punctuation", () => {
  assert.equal(jaccard("Why Eggs Cost More", "why eggs cost more!"), 1);
  assert.equal(jaccard("", "x"), 0);
});

test("outliers: against the same format's median, young videos not judged", () => {
  const now = new Date("2026-12-29T00:00:00Z");
  const v = (id: string, views: number, dur: number, day: string) => ({ id, title: id, publishedAt: `${day}T12:00:00Z`, views, durationSec: dur });
  const r = outliers(
    [v("l1", 1000, 400, "2026-11-01"), v("l2", 1200, 400, "2026-11-10"), v("l3", 9000, 400, "2026-11-20"), v("l4", 800, 400, "2026-12-01"), v("s1", 50000, 40, "2026-12-01"), v("s2", 40000, 40, "2026-12-05"), v("new", 5000, 400, "2026-12-28")],
    now,
  );
  assert.equal(r.median.long, 1100);
  const l3 = r.videos.find((x) => x.id === "l3")!;
  assert.equal(l3.outlier, true);
  assert.equal(l3.ratio, 8.18);
  assert.equal(r.videos.find((x) => x.id === "new")!.ratio, null, "1 day old");
  assert.equal(r.videos.find((x) => x.id === "s1")!.outlier, false, "a Short is judged against Shorts");
  assert.equal(r.videos[0]!.id, "l3");
});
