import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  approvalAfter,
  isApproved,
  keywordSpans,
  monthSlots,
  nextKind,
  nextSlots,
  planProblem,
  progressOf,
  slugOfBlogUrl,
  sortTopics,
  statusAfter,
  upsertPatch,
  weekCompare,
  writingStarts,
  reviewHolds,
  zonedInstant,
  type PlanShape,
} from "../lib/crm/blog-rules";

/** The fields of `got` that `want` names, so a partial match reads as deepEqual. */
const pick = (got: object, want: object): unknown => Object.fromEntries(Object.keys(want).map((k) => [k, (got as Record<string, unknown>)[k]]));

const plan: PlanShape = { enabled: true, weekdays: ["tue"], time: "10:00", timezone: "Asia/Dhaka", perWeek: 1, mode: "auto", mix: { howto: 2, comparison: 1, trend: 1 }, startsOn: "2027-01-05" };

describe("blog plan", () => {
  it("accepts the GoFitment plan", () => assert.equal(planProblem(plan), null));
  it("refuses perWeek that does not match the weekdays", () => assert.match(String(planProblem({ ...plan, perWeek: 2 })), /one weekday per post/));
  it("refuses a bad time, weekday, zone and mix", () => {
    assert.match(String(planProblem({ ...plan, time: "25:00" })), /HH:MM/);
    assert.match(String(planProblem({ ...plan, weekdays: ["tue", "tue"], perWeek: 2 })), /twice/);
    assert.match(String(planProblem({ ...plan, timezone: "Mars/Base" })), /timezone/);
    assert.match(String(planProblem({ ...plan, mix: { howto: 1.5 } })), /mix/);
  });
  it("reads a Dhaka wall clock as the right instant", () => assert.equal(zonedInstant("2027-01-05", "10:00", "Asia/Dhaka").toISOString(), "2027-01-05T04:00:00.000Z"));
});

describe("slots", () => {
  it("waits for startsOn when it is in the future", () => {
    const s = nextSlots(plan, new Date("2026-12-31T06:00:00Z"), 2);
    assert.deepEqual(s.map((d) => d.toISOString()), ["2027-01-05T04:00:00.000Z", "2027-01-12T04:00:00.000Z"]);
  });
  it("skips today's slot once its time has passed", () => {
    const p = { ...plan, startsOn: null };
    assert.equal(nextSlots(p, new Date("2027-01-12T03:59:00Z"), 1)[0]!.toISOString(), "2027-01-12T04:00:00.000Z");
    assert.equal(nextSlots(p, new Date("2027-01-12T04:01:00Z"), 1)[0]!.toISOString(), "2027-01-19T04:00:00.000Z");
  });
  it("counts the month in Dhaka time, not UTC", () => {
    // 31 Jan 2027 20:00 UTC is already 1 Feb in Dhaka: February has 4 Tuesdays.
    assert.equal(monthSlots(plan, new Date("2027-01-31T20:00:00Z")).length, 4);
    assert.equal(monthSlots(plan, new Date("2027-01-15T00:00:00Z")).length, 4); // 5, 12, 19, 26 Jan
  });
});

describe("topics", () => {
  const t = (o: number | null, p: number | null, c: string, slug: string) => ({ ownerPosition: o, priority: p, createdAt: new Date(c), slug });
  it("puts the owner's order before priority, and priority before age", () => {
    const list = [t(null, 40, "2026-12-01", "a"), t(null, 10, "2026-11-01", "b"), t(2, null, "2026-12-05", "c"), t(1, 1, "2026-12-06", "d"), t(null, null, "2026-10-01", "e")];
    assert.deepEqual(sortTopics(list).map((x) => x.slug), ["d", "c", "a", "b", "e"]);
  });
  it("upsert keeps left-out fields, clears an explicit null and never touches status", () => {
    const p = upsertPatch({ title: "T", volume: null, status: "live", ownerPosition: 1 } as never);
    assert.deepEqual(p, { title: "T", volume: null });
  });
});

describe("status from stages", () => {
  it("moves through writing, ready and live", () => {
    assert.equal(statusAfter("research", "running", "next"), "writing");
    assert.equal(statusAfter("review", "done", "writing"), "ready");
    assert.equal(statusAfter("live", "done", "ready"), "live");
  });
  it("leaves the status on a failure, on skipped and after live", () => {
    assert.equal(statusAfter("draft", "failed", "writing"), null);
    assert.equal(statusAfter("draft", "running", "skipped"), null);
    assert.equal(statusAfter("indexed", "running", "live"), null);
  });
});

describe("approval", () => {
  const ok = { approvedAt: new Date("2027-01-05T03:00:00Z"), approvedPr: 812 };
  it("holds for the same PR and is cleared by another", () => {
    assert.deepEqual(approvalAfter(ok, 812), ok);
    assert.deepEqual(approvalAfter(ok, undefined), ok);
    assert.deepEqual(approvalAfter(ok, 813), { approvedAt: null, approvedPr: null });
    assert.equal(isApproved({ ...ok, prNumber: 812 }), true);
    assert.equal(isApproved({ ...ok, prNumber: 813 }), false);
  });
});

describe("mix", () => {
  it("asks for the kind furthest behind its share", () => {
    assert.equal(nextKind({ howto: 2, comparison: 1, trend: 1 }, []), "howto");
    assert.equal(nextKind({ howto: 2, comparison: 1, trend: 1 }, ["howto", "howto"]), "comparison");
    assert.equal(nextKind({}, ["howto"]), null);
  });
});

describe("progress, keywords, urls, google", () => {
  it("finds the running or failed stage", () => {
    assert.deepEqual(pick(progressOf([{ stage: "topic", state: "done" }, { stage: "research", state: "running" }]), { done: 1, total: 7, current: "research", failed: false, running: true }), { done: 1, total: 7, current: "research", failed: false, running: true });
    assert.deepEqual(pick(progressOf([...["topic", "research", "draft", "factcheck", "page", "review", "live"].map((s) => ({ stage: s, state: "done" })), { stage: "indexed", state: "running" }]), { done: 7, current: "indexed", after: { indexed: "running", result14: null } }), { done: 7, current: "indexed", after: { indexed: "running", result14: null } });
    assert.equal(progressOf([{ stage: "topic", state: "done" }, { stage: "draft", state: "failed" }]).failed, true);
    assert.equal(progressOf([]).current, "topic");
    assert.deepEqual(pick(progressOf([{ stage: "live", state: "done" }]), { done: 7, current: "live", failed: false }), { done: 7, current: "live", failed: false });
  });
  it("marks whole keywords only, longest first", () => {
    const s = keywordSpans("Parts lookup by VIN: a VIN lookup, not vinyl.", ["parts lookup by vin", "VIN", "lookup"]);
    assert.deepEqual(s.map((x) => x.keyword), ["parts lookup by vin", "VIN", "lookup"]);
  });
  it("starts writing on the Wednesday of the week before", () => {
    assert.equal(writingStarts(new Date("2027-01-05T04:00:00Z"), "Asia/Dhaka"), "2026-12-30"); // Tue 5 Jan -> Wed 30 Dec
    assert.equal(writingStarts(new Date("2027-01-06T04:00:00Z"), "Asia/Dhaka"), "2026-12-30"); // Wed 6 Jan -> Wed 30 Dec
    assert.equal(writingStarts(new Date("2027-01-07T04:00:00Z"), "Asia/Dhaka"), "2026-12-30"); // Thu 7 Jan -> Wed 30 Dec
  });
  it("reads a slug from a blog url", () => {
    assert.equal(slugOfBlogUrl("https://gofitment.com/blog/aces-and-pies-explained/"), "aces-and-pies-explained");
    assert.equal(slugOfBlogUrl("https://gofitment.com/blog/"), null);
  });
  it("compares Google's last 7 days with the 7 before", () => {
    const rows = [
      { date: "2026-12-28", impressions: 10, clicks: 1, position: 8 },
      { date: "2026-12-27", impressions: 30, clicks: 0, position: 12 },
      { date: "2026-12-20", impressions: 5, clicks: 0, position: 20 },
    ];
    const w = weekCompare(rows)!;
    assert.equal(w.lastDay, "2026-12-28");
    assert.equal(w.now.impressions, 40);
    assert.ok(Math.abs(Number(w.now.position) - 11) < 0.01);
    assert.equal(w.before.impressions, 5);
    assert.equal(weekCompare([]), null);
  });
});

describe("review of one exact text", () => {
  const old = { source: "a", coverImageId: "c1" };
  it("holds when source and cover are left out or unchanged", () => {
    assert.equal(reviewHolds(old, {}), true);
    assert.equal(reviewHolds(old, { source: "a", coverImageId: "c1" }), true);
  });
  it("ends when the source or the cover changes, or there was nothing before", () => {
    assert.equal(reviewHolds(old, { source: "a " }), false);
    assert.equal(reviewHolds(old, { coverImageId: "c2" }), false);
    assert.equal(reviewHolds(old, { coverImageId: null }), false);
    assert.equal(reviewHolds(null, {}), false);
  });
});
