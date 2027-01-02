import assert from "node:assert/strict";
import { test } from "node:test";

import { publishBlocker } from "../lib/crm/youtube-publish";

const now = new Date("2026-12-30T00:00:00Z");
const step = (stepKey: string, position: number, owner: string, done: boolean, doneBy: string | null = done ? "hermes" : null, label = stepKey) => ({ stepKey, position, owner, done, na: false, doneBy, label });
const steps = (approvedBy: string | null) => [
  step("R11", 11, "argus", true, "argus"),
  step("R13", 13, "arif", approvedBy !== null, approvedBy, "You approve the reel"),
  step("R14", 14, "hermes", false, null, "Scheduled at the best free time"),
];
const item = { template: "auto_reel", payload: { media: { videoKey: "production/u/i/film.mp4" } } };
const input = { title: "McDonald's Rent Topped Its Own Restaurant Sales", description: "Source: the 10-K.", publishAt: "2026-12-30T16:30:00Z" };

test("publish gate: owner approval ticked by the owner lets it through", () => {
  assert.equal(publishBlocker(item, steps("arif"), input, now), null);
  assert.equal(publishBlocker(item, steps("manual"), input, now), null);
});

test("publish gate: no approval, or approval ticked by an agent, is refused", () => {
  assert.match(publishBlocker(item, steps(null), input, now)!, /Waiting for your approval/);
  assert.match(publishBlocker(item, steps("hermes"), input, now)!, /Waiting for your approval/);
  assert.match(publishBlocker(item, steps("mcp"), input, now)!, /Waiting for your approval/);
});

test("publish gate: never twice, needs a film, a sane time and title", () => {
  assert.match(publishBlocker({ ...item, payload: { ...item.payload, youtube: { videoId: "abc" } } }, steps("arif"), input, now)!, /Already uploaded/);
  assert.match(publishBlocker({ template: "auto_reel", payload: {} }, steps("arif"), input, now)!, /No finished film/);
  assert.match(publishBlocker(item, steps("arif"), { ...input, publishAt: "2026-12-30T00:05:00Z" }, now)!, /15 minutes/);
  assert.match(publishBlocker(item, steps("arif"), { ...input, publishAt: "2027-06-01T00:00:00Z" }, now)!, /60 days/);
  assert.match(publishBlocker(item, steps("arif"), { ...input, title: "x".repeat(101) }, now)!, /title/);
  assert.match(publishBlocker({ template: "blog_post", payload: item.payload }, steps("arif"), input, now)!, /Only video/);
});

test("publish gate: unfinished earlier steps block", () => {
  const s = steps("arif"); s[0] = step("R11", 11, "argus", false);
  assert.match(publishBlocker(item, s, input, now)!, /Earlier steps are not finished: R11/);
});

import { signMediaLink, verifyMediaLink } from "../lib/storage/media-link";
test("media links: valid until expiry, bound to item and kind", () => {
  const S = "k".repeat(40); const t = Date.parse("2026-12-30T00:00:00Z");
  const { exp, sig } = signMediaLink("item-1", "video", 3600, t, S);
  assert.equal(verifyMediaLink("item-1", "video", String(exp), sig, t + 1000, S), true);
  assert.equal(verifyMediaLink("item-2", "video", String(exp), sig, t + 1000, S), false);
  assert.equal(verifyMediaLink("item-1", "cover", String(exp), sig, t + 1000, S), false);
  assert.equal(verifyMediaLink("item-1", "video", String(exp), sig, t + 3_700_000, S), false);
  assert.equal(verifyMediaLink("item-1", "video", String(exp), sig + "x", t, S), false);
});

test("media links: a read link cannot upload and an upload link cannot read", () => {
  const S = "k".repeat(40); const t = Date.parse("2026-12-30T00:00:00Z");
  const get = signMediaLink("item-1", "video", 3600, t, S);
  const put = signMediaLink("item-1", "video", 3600, t, S, "put");
  assert.equal(verifyMediaLink("item-1", "video", String(put.exp), put.sig, t, S, "put"), true);
  assert.equal(verifyMediaLink("item-1", "video", String(get.exp), get.sig, t, S, "put"), false);
  assert.equal(verifyMediaLink("item-1", "video", String(put.exp), put.sig, t, S, "get"), false);
});

import { dhakaIso, dhakaWeek, isReelItem, nextFreeSlot, slotProblem } from "../lib/crm/youtube-slots";
const D = (iso: string) => Date.parse(iso);
const cal = [
  { id: "mcd", at: D("2026-12-30T22:30:00+06:00"), reel: true },
  { id: "ep07", at: D("2026-12-31T22:00:00+06:00"), reel: false },
  { id: "ep08", at: D("2027-01-02T22:00:00+06:00"), reel: false },
];
test("slots: one upload a day, reels capped at 3 a week (Mon-Sun Dhaka)", () => {
  assert.equal(dhakaWeek(D("2027-01-03T22:30:00+06:00")), "2026-12-28");
  assert.equal(dhakaWeek(D("2027-01-04T00:10:00+06:00")), "2027-01-04");
  assert.match(slotProblem(cal, "gas", D("2026-12-30T22:30:00+06:00"), true)!, /one upload a day/);
  assert.equal(slotProblem(cal, "mcd", D("2026-12-30T22:30:00+06:00"), true), null);
  const two = [...cal, { id: "swipe", at: D("2027-01-01T22:30:00+06:00"), reel: true }, { id: "gas", at: D("2027-01-03T22:30:00+06:00"), reel: true }];
  assert.match(slotProblem(two, "bag", D("2026-12-29T22:30:00+06:00"), true)!, /limit is 3/);
});
test("slots: next free slot skips taken days, full weeks and the 2-hour lead", () => {
  const now = D("2026-12-30T07:40:00+06:00");
  assert.equal(dhakaIso(nextFreeSlot(cal, "swipe", true, now)!), "2027-01-01T22:30:00+06:00");
  const more = [...cal, { id: "swipe", at: D("2027-01-01T22:30:00+06:00"), reel: true }];
  assert.equal(dhakaIso(nextFreeSlot(more, "gas", true, now)!), "2027-01-03T22:30:00+06:00");
  const full = [...more, { id: "gas", at: D("2027-01-03T22:30:00+06:00"), reel: true }, { id: "ep09", at: D("2027-01-04T22:00:00+06:00"), reel: false }];
  assert.equal(dhakaIso(nextFreeSlot(full, "bag", true, now)!), "2027-01-05T22:30:00+06:00");
  assert.equal(dhakaIso(nextFreeSlot([], "x", true, D("2026-12-30T21:00:00+06:00"))!), "2026-12-31T22:30:00+06:00");
  assert.equal(isReelItem({ template: null, title: "YT Short · swipe01r" }), true);
  assert.equal(isReelItem({ template: "youtube_video", title: "EP07 · Dollar General" }), false);
});
test("slots: the channel plan's weekly numbers replace the 3 + 1 default", () => {
  const daily = { reelsPerWeek: 7, longPerWeek: 0 };
  const four = [0, 1, 2, 3].map((i) => ({ id: `r${i}`, at: D(`2026-12-${28 + i}T20:00:00+06:00`), reel: true }));
  assert.equal(slotProblem(four, "x", D("2027-01-01T20:00:00+06:00"), true, daily), null);
  assert.match(slotProblem(four, "x", D("2027-01-01T20:00:00+06:00"), true)!, /limit is 3/);
  assert.match(slotProblem([], "x", D("2027-01-01T20:00:00+06:00"), false, daily)!, /limit is 0/);
  assert.equal(dhakaIso(nextFreeSlot(four, "x", true, D("2026-12-30T07:40:00+06:00"), 20, 0, 60, daily)!), "2027-01-01T20:00:00+06:00");
});

import { facebookBlocker, fbStep } from "../lib/crm/facebook-publish";
import { ytStep } from "../lib/crm/youtube-publish";
const pstep = (stepKey: string, position: number, owner: string, label: string, done: boolean, doneBy: string | null = done ? "hermes" : null, na = false) => ({ stepKey, position, owner, done, na, doneBy, label });
const pSteps = (approvedBy: string | null, ytDone = false) => [
  pstep("P1", 1, "hermes", "Film built and passed the technical checks", true),
  pstep("P2", 2, "argus", "Argus video review (every frame, text, sources)", true, "argus"),
  pstep("P3", 3, "arif", "You approve the reel", approvedBy !== null, approvedBy),
  pstep("P4", 4, "hermes", "Scheduled on YouTube", ytDone),
  pstep("P5", 5, "hermes", "Scheduled on the Facebook Page", false),
];
const pItem = { template: "auto_publish", payload: { media: { videoKey: "production/u/i/film.mp4" } } };
const fbIn = { description: "দুটি হালকা বাক্য... ভিডিওর কণ্ঠ ও অ্যানিমেশন AI দিয়ে তৈরি।", publishAt: "2027-01-05T20:00:00+06:00" };

test("auto_publish: YouTube and Facebook steps are told apart", () => {
  assert.equal(ytStep(pSteps("arif"))!.stepKey, "P4");
  assert.equal(fbStep(pSteps("arif"))!.stepKey, "P5");
  assert.equal(publishBlocker(pItem, pSteps("arif"), { title: "দুটি হালকা বাক্য #shorts", description: "x", publishAt: fbIn.publishAt }, now), null);
});

test("facebook gate: owner approval, never twice, no links, 28 days, YouTube may still be open", () => {
  assert.equal(facebookBlocker(pItem, pSteps("arif"), fbIn, now), null);
  assert.match(facebookBlocker(pItem, pSteps(null), fbIn, now)!, /Waiting for your approval/);
  assert.match(facebookBlocker(pItem, pSteps("argus"), fbIn, now)!, /Waiting for your approval/);
  assert.match(facebookBlocker({ ...pItem, payload: { ...pItem.payload, facebook: { videoId: "1" } } }, pSteps("arif"), fbIn, now)!, /refusing a second/);
  assert.match(facebookBlocker(pItem, pSteps("arif"), { ...fbIn, description: "see https://x.y" }, now)!, /links/);
  assert.match(facebookBlocker(pItem, pSteps("arif"), { ...fbIn, publishAt: "2027-02-20T20:00:00+06:00" }, now)!, /28 days/);
  assert.match(facebookBlocker({ template: "auto_reel", payload: pItem.payload }, steps("arif"), fbIn, now)!, /no Facebook publish step/);
  const naFb = pSteps("arif").map((s) => (s.stepKey === "P5" ? { ...s, na: true } : s));
  assert.match(facebookBlocker(pItem, naFb, fbIn, now)!, /already closed/);
});

test("slots: a 7 reels + 1 long plan lets the long video share a day with one reel", () => {
  const plan = { reelsPerWeek: 7, longPerWeek: 1 };
  const sat = D("2027-01-09T21:00:00+06:00");
  const reelSat = [{ id: "r", at: D("2027-01-09T23:00:00+06:00"), reel: true }];
  assert.equal(slotProblem(reelSat, "x", sat, false, plan), null); // long + reel on Saturday
  assert.match(slotProblem(reelSat, "x", sat, true, plan)!, /already has a reel/); // never two reels
  assert.match(slotProblem(reelSat, "x", sat, false)!, /one upload a day/); // 3 + 1 plan: still one a day
});

import { manualSlotProblem } from "../lib/crm/youtube-slots";
test("manual move: the owner's time wins over the day rule; only uploads within an hour clash", () => {
  const taken = [{ id: "a", at: D("2027-01-09T20:00:00+06:00"), reel: false }, { id: "b", at: D("2027-01-09T23:00:00+06:00"), reel: true }];
  assert.equal(manualSlotProblem(taken, ["x"], D("2027-01-09T21:30:00+06:00")), null); // third upload that day, 90 min apart
  assert.match(manualSlotProblem(taken, ["x"], D("2027-01-09T22:30:00+06:00"))!, /within an hour/);
  assert.equal(manualSlotProblem(taken, ["x", "b"], D("2027-01-09T22:30:00+06:00")), null); // swap partner ignored
});

test("a plan of 14 reels a week: two a day, 4 hours apart, never three", () => {
  const plan = { reelsPerWeek: 14, longPerWeek: 0 };
  const T = (s: string) => Date.parse(`2027-01-04T${s}:00+06:00`);
  const eve = [{ id: "a", at: T("20:00"), reel: true, title: "A" }];
  assert.equal(slotProblem(eve, "x", T("14:00"), true, plan), null);
  assert.match(slotProblem(eve, "x", T("17:00"), true, plan)!, /less than 4 hours/);
  const two = [...eve, { id: "b", at: T("14:00"), reel: true, title: "B" }];
  assert.match(slotProblem(two, "x", T("08:00"), true, plan)!, /2 reels a day/);
  assert.equal(slotProblem(two, "b", T("14:00"), true, plan), null); // its own slot
  assert.match(slotProblem(eve, "x", T("14:00"), true, { reelsPerWeek: 7, longPerWeek: 0 })!, /one upload a day/);
  assert.equal(dhakaIso(nextFreeSlot(eve, "x", true, T("09:00"), 20, 0, 60, plan)!), "2027-01-05T20:00:00+06:00");
});
