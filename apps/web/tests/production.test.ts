import assert from "node:assert/strict";
import { test } from "node:test";

import { phaseChips, shortTitle, statusLine, videoStage, weekCount } from "../lib/crm/production";

const now = new Date("2026-12-30T08:00:00+06:00");
const at = (iso: string) => new Date(iso);
const step = (stepKey: string, position: number, phase: string, owner: string, done = false, startedAt: Date | null = null) => ({ stepKey, position, phase, label: stepKey, owner, done, na: false, startedAt });
const reel = (n: number, running = false) =>
  [
    ["R1", "1. Idea", "hermes"], ["R2", "1. Idea", "hermes"], ["R3", "2. Research", "hermes"], ["R10", "5. Video", "hermes"],
    ["R11", "6. Review", "argus"], ["R12", "6. Review", "argus"], ["R13", "7. Your OK", "arif"], ["R14", "8. Publish", "hermes"],
  ].map(([k, ph, o], i) => step(k!, i + 1, ph!, o!, i < n, running && i === n ? at("2026-12-30T07:50:00+06:00") : null));
const item = (o: Partial<{ title: string; status: string; template: string | null; publishStatus: string | null; scheduledAt: Date | null }> = {}) => ({
  title: "YT Short · swipe01r · Debit swipe fee", status: "doing", template: "auto_reel", publishStatus: null, scheduledAt: null, ...o,
});

test("stage: one status from the steps and the item", () => {
  assert.equal(videoStage(item({ status: "todo" }), reel(0), now), "queued");
  assert.equal(videoStage(item(), reel(2, true), now), "making");
  assert.equal(videoStage(item(), reel(4), now), "review");
  assert.equal(videoStage(item(), reel(6), now), "waiting");
  assert.equal(videoStage(item(), reel(7), now), "publishing");
  assert.equal(videoStage(item({ status: "done", scheduledAt: at("2027-01-01T22:30:00+06:00") }), reel(8), now), "scheduled");
  assert.equal(videoStage(item({ status: "done", scheduledAt: at("2026-12-29T22:30:00+06:00") }), reel(8), now), "live");
  assert.equal(videoStage(item({ publishStatus: "published" }), [], now), "live");
  assert.equal(videoStage(item({ publishStatus: "failed" }), [], now), "failed");
  assert.equal(videoStage(item({ status: "dropped" }), [], now), null);
  assert.equal(videoStage(item({ template: null, status: "todo" }), [], now), "queued");
  const fut = at("2027-01-05T20:00:00+06:00");
  assert.equal(videoStage({ ...item({ template: null, status: "todo", scheduledAt: fut }), externalId: "yzh_fo5XITE" }, [], now), "scheduled");
  assert.equal(videoStage({ ...item({ template: null, status: "todo", scheduledAt: fut }), notes: "Scheduled in Meta Business Suite, 20:00 Dhaka." }, [], now), "scheduled");
  assert.equal(videoStage({ ...item({ template: null, status: "todo", scheduledAt: fut }), notes: "Idea only" }, [], now), "queued");
});

test("phase chips fold steps and mark running / waiting", () => {
  const c = phaseChips(reel(2, true));
  assert.deepEqual(c.map((x) => x.name), ["Idea", "Research", "Video", "Review", "Your OK", "Publish"]);
  assert.equal(c[0]!.state, "done");
  assert.equal(c[1]!.state, "running");
  assert.equal(phaseChips(reel(6))[4]!.state, "waiting");
  assert.match(statusLine("making", reel(2, true), item(), now), /AI working: R3 · 10m/);
});

test("week count: Mon-Sun Dhaka, scheduled or live, one video on two networks counts once", () => {
  const w = weekCount(
    [
      { ...item({ status: "done", scheduledAt: at("2026-12-30T22:30:00+06:00") }), kind: "video" },
      { ...item({ title: "YT · D04 · সালামের পর", template: null, status: "done", scheduledAt: at("2026-12-31T20:00:00+06:00") }), kind: "video" },
      { ...item({ title: "FB · D04 · সালামের পর", template: null, status: "done", scheduledAt: at("2026-12-31T20:00:00+06:00") }), kind: "video" },
      { ...item({ title: "YT · EP02 · A long one", template: null, status: "done", scheduledAt: at("2027-01-02T21:00:00+06:00") }), kind: "video" },
      { ...item({ status: "done", scheduledAt: at("2027-01-04T22:30:00+06:00") }), kind: "video" },
      { ...item({ status: "doing", scheduledAt: at("2027-01-01T22:30:00+06:00") }), kind: "video" },
    ],
    now,
  );
  assert.deepEqual(w, { reels: 2, long: 1, week: "2026-12-28" });
  assert.equal(shortTitle("EP07 · Dollar General Cut Self-Checkout (working title)"), "Dollar General Cut Self-Checkout");
});

import { cadenceOf, monthTarget, progress } from "../lib/crm/cadence";
import { outgoing } from "../lib/crm/production";

test("cadence: stored value with defaults, month target, week and month progress", () => {
  assert.deepEqual(cadenceOf({ reelsPerWeek: 7, reelTime: "20:00", longPerWeek: "x" }), { reelsPerWeek: 7, longPerWeek: 1, reelTime: "20:00", longTime: "22:00" });
  assert.deepEqual(cadenceOf(null), { reelsPerWeek: 3, longPerWeek: 1, reelTime: "22:30", longTime: "22:00" });
  assert.equal(cadenceOf({ reelTime: "25:00" }).reelTime, "22:30");
  assert.equal(monthTarget(3, Date.parse("2026-12-30T08:00:00+06:00")), 13); // 3 x 31 / 7
  assert.equal(monthTarget(7, Date.parse("2027-02-10T08:00:00+06:00")), 28);
  const out = outgoing(
    [
      { ...item({ status: "done", scheduledAt: at("2026-12-30T22:30:00+06:00") }), kind: "video" },
      { ...item({ title: "YT Short · gas01r · Gas", status: "done", scheduledAt: at("2027-01-03T22:30:00+06:00") }), kind: "video" },
      { ...item({ title: "YT Short · old · Old", status: "done", scheduledAt: at("2026-12-20T22:30:00+06:00") }), kind: "video" },
      { ...item({ title: "YT · EP03 · Long one", template: null, status: "done", scheduledAt: at("2026-12-23T21:00:00+06:00") }), kind: "video" },
    ],
    now,
  );
  const p = progress(out, cadenceOf({ reelsPerWeek: 2, longPerWeek: 1 }), now.getTime());
  assert.deepEqual(p.week.reels, { done: 2, target: 2 });
  assert.deepEqual(p.week.long, { done: 0, target: 1 });
  assert.equal(p.week.complete, false);
  assert.deepEqual(p.month.reels, { done: 2, target: 9 }); // Jan 3 is next month; Dec 20 and Dec 30 count
  assert.equal(p.month.long.done, 1);
  assert.equal(progress(out, cadenceOf({ reelsPerWeek: 2, longPerWeek: 0 }), now.getTime()).week.complete, true);
});

import { withChannel } from "../lib/crm/production";
test("progress counts what went out from the channel and what is coming from the CRM", () => {
  const t = now.getTime();
  const crm = [
    { at: t - 86_400_000, reel: true, vid: "aaaaaaaaaaa" }, // live, also on the channel
    { at: t - 3_600_000, reel: true, vid: "bbbbbbbbbbb" }, // live, channel sync has not seen it yet
    { at: t - 2 * 86_400_000, reel: true, vid: null }, // live, no id: the channel list decides
    { at: t + 86_400_000, reel: true, vid: "ccccccccccc" }, // scheduled
  ];
  const ch = [
    { at: t - 86_400_000, reel: true, vid: "aaaaaaaaaaa" },
    { at: t - 2 * 86_400_000, reel: true, vid: "ddddddddddd" }, // uploaded by hand in Studio
  ];
  assert.equal(withChannel(crm, ch, t).length, 4);
  assert.equal(withChannel(crm, null, t).length, 4);
  assert.deepEqual(withChannel(crm, ch, t).map((o) => o.vid).sort(), ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"]);
});

import { postingDays } from "../lib/crm/production";
test("posts: server-scheduled posts are Scheduled; posting days count a day once", () => {
  const post = (o: Partial<{ title: string; status: string; publishStatus: string | null; scheduledAt: Date | null }>) => ({ ...item({ template: null, status: "todo", ...o }), kind: "post" });
  assert.equal(videoStage(post({ publishStatus: "scheduled", scheduledAt: at("2026-12-31T10:00:00+06:00") }), [], now), "scheduled");
  assert.equal(videoStage(post({ publishStatus: "scheduled", scheduledAt: at("2026-12-30T07:00:00+06:00") }), [], now), "publishing");
  assert.equal(videoStage(post({ status: "done", publishStatus: "published", scheduledAt: at("2026-12-29T10:00:00+06:00") }), [], now), "live");
  const days = postingDays(
    [
      post({ title: "FB · a", publishStatus: "scheduled", scheduledAt: at("2026-12-31T10:00:00+06:00") }),
      post({ title: "Pin · a", publishStatus: "scheduled", scheduledAt: at("2026-12-31T10:20:00+06:00") }),
      post({ title: "FB · b", status: "done", publishStatus: "published", scheduledAt: at("2026-12-29T10:00:00+06:00") }),
      post({ title: "idea", scheduledAt: at("2027-01-02T10:00:00+06:00") }),
    ],
    now,
  );
  assert.equal(days.length, 2);
});

import { formatOf } from "../lib/crm/channel-growth";
test("format: vertical up to 3 minutes is a Short; without the aspect, 60 s", () => {
  // Schematic Street, Dec 2026: 1:18 and 1:04 Shorts were counted as long videos.
  assert.equal(formatOf(78, true), "short");
  assert.equal(formatOf(64, true), "short");
  assert.equal(formatOf(181, true), "long");
  assert.equal(formatOf(657, false), "long");
  assert.equal(formatOf(45, false), "long"); // a short horizontal clip is not a Short
  assert.equal(formatOf(60, null), "short");
  assert.equal(formatOf(64, null), "long");
});
