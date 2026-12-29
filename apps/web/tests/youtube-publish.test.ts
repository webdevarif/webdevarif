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
