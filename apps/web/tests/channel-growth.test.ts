/**
 * Channel growth rules (pure).
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/channel-growth.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, formatOf, maskPhone, median, nicheReport, parseNiches, phoneLedger, scoreOf, verdictOf, videoGrowth, viewsAfter, type VideoGrowth } from "../lib/crm/channel-growth";

test("Shorts are 60 seconds or less", () => {
  assert.equal(formatOf(45), "short");
  assert.equal(formatOf(60), "short");
  assert.equal(formatOf(61), "long");
  assert.equal(formatOf(0), "long", "unknown length counts as long");
});

test("views after N days come from the first daily point on or after that day", () => {
  const pts = [
    { day: "2026-12-01", views: 10 },
    { day: "2026-12-03", views: 80 },
    { day: "2026-12-04", views: 120 },
    { day: "2026-12-08", views: 400 },
  ];
  assert.equal(viewsAfter(pts, "2026-12-01", 2, "2026-12-29"), 80);
  assert.equal(viewsAfter(pts, "2026-12-01", 7, "2026-12-29"), 400);
  assert.equal(viewsAfter(pts, "2026-12-01", 7, "2026-12-05"), null, "not 7 days old yet");
  assert.equal(viewsAfter([{ day: "2026-12-20", views: 900 }], "2026-12-01", 7, "2026-12-29"), null, "tracking started too late");
  assert.equal(viewsAfter([{ day: "2026-12-09", views: 500 }], "2026-12-01", 7, "2026-12-29"), 500, "a point one day late is still used");
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
});

test("a video's growth row and its score", () => {
  const g = videoGrowth({ videoId: "a", title: "A", publishedAt: "2026-12-01T15:00:00Z", durationSec: 380, microNiche: "food", views: 900 }, [{ day: "2026-12-08", views: 400 }], "2026-12-29");
  assert.equal(g.format, "long");
  assert.equal(g.views7d, 400);
  assert.equal(g.ageDays, 28);
  assert.deepEqual(scoreOf(g), { value: 400, measured: true });
  assert.deepEqual(scoreOf({ ...g, views7d: null }), { value: 900, measured: false }, "old untracked video: lifetime views, marked");
  assert.equal(scoreOf({ ...g, views7d: null, ageDays: 3 }), null, "too young to judge");
});

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([1, 9, 3]), 3);
  assert.equal(median([1, 2, 3, 10]), 2.5);
});

test("verdicts: grow, keep, test more, drop", () => {
  assert.equal(verdictOf(2, 3), "test_more", "too few videos");
  assert.equal(verdictOf(3, 1.6), "grow");
  assert.equal(verdictOf(4, 1), "keep");
  assert.equal(verdictOf(4, 0.3), "keep", "dropping needs 5 videos");
  assert.equal(verdictOf(5, 0.4), "drop");
  assert.equal(verdictOf(5, null), "test_more");
});

const v = (id: string, niche: string | null, format: "short" | "long", views7d: number | null, views = 0, ageDays = 20): VideoGrowth => ({
  videoId: id,
  title: id,
  publishedDay: "2026-12-01",
  format,
  microNiche: niche,
  views,
  views48h: null,
  views7d,
  ageDays,
  avgViewPct: null,
});

test("niche report compares each niche with the channel median of the same format", () => {
  const vids = [
    v("l1", "food", "long", 1000),
    v("l2", "food", "long", 1200),
    v("l3", "food", "long", 900),
    v("l4", "tech", "long", 100),
    v("l5", "tech", "long", 120),
    v("l6", "tech", "long", 90),
    v("l7", "tech", "long", 80),
    v("l8", "tech", "long", 110),
    v("s1", "food", "short", 5000),
    v("s2", null, "short", 300),
    v("y1", "food", "long", null, 50, 2),
  ];
  const { rows, channelMedian } = nicheReport(vids);
  assert.equal(channelMedian.long, 115);
  assert.equal(channelMedian.short, 2650);
  const food = rows.find((r) => r.microNiche === "food" && r.format === "long")!;
  assert.equal(food.videos, 3, "the 2-day-old video is not judged yet");
  assert.equal(food.median, 1000);
  assert.equal(food.verdict, "grow");
  const tech = rows.find((r) => r.microNiche === "tech")!;
  assert.equal(tech.verdict, "keep", "100/115 is not a drop");
  const untagged = rows.find((r) => r.microNiche === null)!;
  assert.equal(untagged.verdict, "test_more");
  assert.equal(rows[0]!.format, "long", "long videos first");
  assert.equal(food.retention, null, "no analytics connected");
  const withRet = nicheReport([{ ...v("r1", "a", "long", 100), avgViewPct: 40 }, { ...v("r2", "a", "long", 100), avgViewPct: 50 }, v("r3", "a", "long", 100)]).rows[0]!;
  assert.equal(withRet.retention, 45, "median of the videos that have it");
  const lifetime = nicheReport([v("o1", "x", "long", null, 700, 40)]).rows[0]!;
  assert.equal(lifetime.measured, false);
});

test("the phone ledger: 2 channels a year per number, and when a slot frees", () => {
  const led = phoneLedger(
    [
      { phoneLabel: "GP …4521", channel: "Tasbih Kotha", verifiedOn: "2026-03-01" },
      { phoneLabel: "…4521", channel: "Sticker Price Stories", verifiedOn: "2026-11-20" },
      { phoneLabel: "Robi …1180", channel: "Schematic Street", verifiedOn: "2026-12-26" },
      { phoneLabel: "BL …7000", channel: "Old channel", verifiedOn: "2025-01-10" },
    ],
    "2026-12-29",
  );
  const gp = led.find((l) => l.phoneLabel.startsWith("GP"))!;
  assert.equal(gp.inLastYear, 2);
  assert.equal(gp.full, true);
  assert.equal(gp.nextFreeOn, "2027-03-01");
  const robi = led.find((l) => l.phoneLabel.startsWith("Robi"))!;
  assert.equal(robi.full, false);
  assert.equal(robi.nextFreeOn, null);
  assert.equal(led.find((l) => l.phoneLabel.startsWith("BL"))!.inLastYear, 0, "older than a year");
  assert.equal(led.length, 3, "'GP …4521' and '…4521' are the same number");
  assert.equal(phoneLedger([{ phoneLabel: "Mom's phone", channel: "A", verifiedOn: "2026-06-01" }, { phoneLabel: "mom's phone", channel: "B", verifiedOn: "2026-07-01" }], "2026-12-29")[0]!.full, true, "no digits: the label itself");
});

test("phone labels never keep the full number", () => {
  assert.equal(maskPhone("GP +880 1711-234521"), "GP …4521");
  assert.equal(maskPhone("01711234521"), "…4521");
  assert.equal(maskPhone("Mom's Robi …1180"), "Mom's Robi …1180");
});

test("micro-niche list from text", () => {
  assert.deepEqual(parseNiches("Food prices, Housing\nTech & gadgets\nfood prices"), [
    { key: "food-prices", label: "Food prices" },
    { key: "housing", label: "Housing" },
    { key: "tech-gadgets", label: "Tech & gadgets" },
  ]);
  assert.equal(parseNiches("জিকির, দোয়া")[0]!.key, "জিকির", "Bangla labels keep their letters");
  assert.equal(parseNiches(Array.from({ length: 30 }, (_, i) => `n${i}`).join(",")).length, 20);
});
