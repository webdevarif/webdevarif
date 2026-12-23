import assert from "node:assert/strict";
import { test } from "node:test";

import { ReplySchema, SafetySchema, bouncedAddresses, inSendWindow, matchSender, replyQueries, sendBlockers, sendableStages, settingsOf, type SendCandidate } from "../lib/outreach/rules";

const ready: SendCandidate = {
  email: "cs@thyrm.com",
  stage: "drafted",
  status: "draft",
  optOut: false,
  draft: { subject: "A YMM search for Thyrm", body: "Hi", html: "<html></html>", problems: [] },
  fit: { fit: "good", score: 82 },
};

test("settings default to off, 5 a day, and clamp the cap", () => {
  assert.deepEqual(settingsOf({}), { mode: "off", dailyCap: 5 });
  assert.deepEqual(settingsOf({ auto: "auto", dailyCap: 50 }), { mode: "auto", dailyCap: 20 });
  assert.deepEqual(settingsOf({ auto: "yes", dailyCap: 0 }), { mode: "off", dailyCap: 1 });
  assert.deepEqual(settingsOf({ auto: "approved", dailyCap: "abc" }), { mode: "approved", dailyCap: 5 });
});

test("the owner may send any clean draft", () => {
  assert.deepEqual(sendBlockers(ready, "owner", "off"), []);
  assert.deepEqual(sendBlockers({ ...ready, stage: "check" }, "owner", "off"), []);
  assert.ok(sendBlockers({ ...ready, email: null }, "owner", "off").includes("no email address"));
  assert.ok(sendBlockers({ ...ready, status: "sent" }, "owner", "off").includes("already contacted"));
  assert.ok(sendBlockers({ ...ready, optOut: true }, "mcp", "off").includes("asked not to be contacted"));
  assert.ok(sendBlockers({ ...ready, draft: { ...ready.draft!, problems: ["more than one link"] } }, "owner", "off")[0]!.startsWith("draft needs a fix"));
  assert.ok(sendBlockers({ ...ready, draft: { ...ready.draft!, html: null } }, "owner", "off").some((x) => x.includes("template")));
  assert.ok(sendBlockers({ ...ready, stage: "sent" }, "owner", "off").length > 0);
  assert.ok(sendBlockers({ ...ready, stage: "sending" }, "owner", "off").length > 0);
});

test("automatic sending follows the mode", () => {
  assert.deepEqual(sendableStages("auto", "off"), []);
  assert.ok(sendBlockers(ready, "auto", "off").length > 0);
  assert.ok(sendBlockers(ready, "auto", "approved").length > 0, "approved mode does not send plain drafts");
  assert.deepEqual(sendBlockers({ ...ready, stage: "approved" }, "auto", "approved"), []);
  assert.deepEqual(sendBlockers(ready, "auto", "auto"), []);
  assert.ok(sendBlockers({ ...ready, fit: { fit: "maybe", score: 70 } }, "auto", "auto").some((x) => x.includes("good fits")));
  assert.ok(sendBlockers({ ...ready, fit: { fit: "good", score: 40 } }, "auto", "auto").some((x) => x.includes("good fits")));
  assert.deepEqual(sendBlockers({ ...ready, stage: "approved", fit: { fit: "maybe", score: 40 } }, "auto", "auto"), [], "an approved draft goes even if the AI was unsure");
  assert.ok(sendBlockers({ ...ready, stage: "check" }, "auto", "auto").length > 0, "a held draft never goes automatically");
  assert.ok(sendBlockers({ ...ready, stage: "send_failed" }, "auto", "auto").length > 0, "a failed send is never retried automatically");
});

test("sending window is weekdays 14:00 to 22:00 UTC", () => {
  assert.equal(inSendWindow(new Date("2026-12-23T15:00:00Z")), true); // Wednesday
  assert.equal(inSendWindow(new Date("2026-12-23T13:59:00Z")), false);
  assert.equal(inSendWindow(new Date("2026-12-23T22:00:00Z")), false);
  assert.equal(inSendWindow(new Date("2026-12-26T15:00:00Z")), false); // Saturday
  assert.equal(inSendWindow(new Date("2026-12-27T15:00:00Z")), false); // Sunday
});

test("reply queries cover addresses and company domains, not free mail domains", () => {
  const q = replyQueries(["cs@thyrm.com", "Shop@Gmail.com", "help@niche.com"], 3);
  assert.equal(q.length, 1);
  assert.ok(q[0]!.includes("cs@thyrm.com"));
  assert.ok(q[0]!.includes("@thyrm.com"));
  assert.ok(q[0]!.includes("shop@gmail.com"));
  assert.ok(!q[0]!.includes("@gmail.com OR") || q[0]!.includes("shop@gmail.com"));
  assert.ok(!/ @gmail\.com/.test(q[0]!.replace("shop@gmail.com", "")));
  assert.ok(q[0]!.endsWith("newer_than:3d -in:sent"));
  assert.equal(replyQueries(Array.from({ length: 30 }, (_, i) => `a${i}@gmail.com`), 2).length, 3);
  assert.ok(replyQueries(["a@b.com"], 400)[0]!.includes("newer_than:30d"));
});

test("a reply is matched to its prospect", () => {
  const ps = [{ id: 1, contactEmail: "cs@thyrm.com" }, { id: 2, contactEmail: "shop@gmail.com" }, { id: 3, contactEmail: "a@two.com" }, { id: 4, contactEmail: "b@two.com" }];
  assert.equal(matchSender("CS@thyrm.com", ps)?.id, 1);
  assert.equal(matchSender("owner@thyrm.com", ps)?.id, 1, "same company domain");
  assert.equal(matchSender("other@gmail.com", ps), null, "free mail never matches by domain");
  assert.equal(matchSender("c@two.com", ps), null, "two prospects share the domain: unclear");
});

test("bounces name the address", () => {
  assert.deepEqual(bouncedAddresses("Delivery to cs@thyrm.com failed permanently", ["CS@thyrm.com", "x@y.com"]), ["CS@thyrm.com"]);
});

test("AI answer shapes", () => {
  assert.ok(ReplySchema.safeParse({ intent: "unsubscribe", summary: "Asked to stop." }).success);
  assert.equal(ReplySchema.safeParse({ intent: "angry", summary: "" }).success, false);
  assert.ok(SafetySchema.safeParse({ ok: false, issues: ["claims 500 stores"] }).success);
});
