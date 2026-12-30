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
