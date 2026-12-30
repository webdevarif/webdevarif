import assert from "node:assert/strict";
import { test } from "node:test";

import { FOLLOWUP_DAYS, ReplySchema, SafetySchema, bouncedAddresses, followupProblems, followupState, followupSystem, guardVerdict, inRecipientWindow, inSendWindow, utcOffsetOf, matchSender, matchThread, replyQueries, returnDateOf, followupAfterAway, sendBlockers, sendableStages, settingsOf, type SendCandidate } from "../lib/outreach/rules";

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

test("automatic mail only in the store's own office hours", () => {
  const wed = (h: number) => new Date(`2026-12-23T${String(h).padStart(2, "0")}:30:00Z`);
  assert.equal(inRecipientWindow("United States", wed(15)), true); // 10:30 New York
  assert.equal(inRecipientWindow("United States", wed(13)), false); // 08:30
  assert.equal(inRecipientWindow("United Kingdom", wed(9)), true);
  assert.equal(inRecipientWindow("United Kingdom", wed(18)), false);
  assert.equal(inRecipientWindow("Australia", wed(0)), true); // 10:30 Sydney
  assert.equal(inRecipientWindow("Australia", wed(15)), false); // 01:30 at night
  assert.equal(inRecipientWindow("Australia", new Date("2026-12-25T23:30:00Z")), false); // Saturday there
  assert.equal(inRecipientWindow(null, wed(15)), true); // unknown = US Eastern
  assert.equal(utcOffsetOf("India"), 5.5);
});

const base = { status: "sent", stage: "sent", followUps: 0, lastOutAt: new Date("2026-12-01T15:00:00Z"), replied: false, optOut: false, bounced: false, threaded: true };
test("follow-up 1 after 4 days, follow-up 2 after 7 more, then No answer", () => {
  const day = (d: number) => new Date(base.lastOutAt.getTime() + d * 86400_000);
  assert.deepEqual(followupState(base, day(3)).kind, "wait");
  assert.deepEqual(followupState(base, day(FOLLOWUP_DAYS[0])), { kind: "due", step: 1 });
  assert.deepEqual(followupState({ ...base, followUps: 1 }, day(6)).kind, "wait");
  assert.deepEqual(followupState({ ...base, followUps: 1 }, day(7)), { kind: "due", step: 2 });
  assert.equal(followupState({ ...base, followUps: 2 }, day(6)).kind, "wait");
  assert.equal(followupState({ ...base, followUps: 2 }, day(7)).kind, "ghost");
});

test("never a follow-up after a reply, opt-out, bounce or without the thread", () => {
  const late = new Date("2026-12-20T15:00:00Z");
  for (const c of [{ replied: true }, { optOut: true }, { bounced: true }, { threaded: false }, { status: "replied" }, { stage: "following_up" }]) {
    assert.equal(followupState({ ...base, ...c }, late).kind, "never", JSON.stringify(c));
  }
});

test("follow-up text rules", () => {
  const ok = "Hi Shapengo team,\n\nBringing my note from last week back up in case it got buried. If adding Year, Make, Model search to your store is on the list, I am happy to set up your first fitment import for you so you can see it working on your own products.\n\nNo pressure either way.";
  assert.deepEqual(followupProblems(ok), []);
  assert.ok(followupProblems(ok + " See https://apps.shopify.com/gofitment").includes("contains a link"));
  assert.ok(followupProblems("Hi, I saw your review of EasySearch and wanted to follow up on my earlier email about the app for your store, it would help a lot with your parts catalogue and customers.").includes("mentions their review"));
  assert.ok(followupProblems(ok + " It is 50% faster.").includes("uses a banned claim"));
  assert.ok(followupProblems("Hi, quick note.").some((p) => p.startsWith("length")));
});

test("the guard pauses on bounces, opt-outs, failures, AI holds or a broken mailbox", () => {
  const clean = { bounced: false, unsubscribed: false };
  const g = { recent: Array(10).fill(clean), failuresInRow: 0, holdsInRow: 0, mailboxBroken: null };
  assert.equal(guardVerdict(g).pause, false);
  assert.equal(guardVerdict({ ...g, recent: [{ bounced: true, unsubscribed: false }, clean, { bounced: true, unsubscribed: false }] }).pause, true);
  assert.equal(guardVerdict({ ...g, recent: [{ bounced: true, unsubscribed: false }, ...Array(9).fill(clean)] }).pause, false);
  assert.equal(guardVerdict({ ...g, recent: Array(3).fill({ bounced: false, unsubscribed: true }) }).pause, true);
  assert.equal(guardVerdict({ ...g, failuresInRow: 3 }).pause, true);
  assert.equal(guardVerdict({ ...g, holdsInRow: 5 }).pause, true);
  assert.match(guardVerdict({ ...g, mailboxBroken: "expired" }).reason ?? "", /Mailbox problem/);
});

test("away notices: Holdcom's 'reopen on 4th of January 2027' and other shapes", () => {
  const now = new Date("2026-12-24T00:20:41Z");
  const holdcom = "Thanks for contacting HOLDCOM AUTO PARTS. We're closed for a short break and will reopen on 4th of January 2027. We've received your email and will respond when we reopen.";
  assert.equal(returnDateOf(holdcom, now)?.toISOString().slice(0, 10), "2027-01-04");
  assert.equal(returnDateOf("I am out of the office until January 5, back in the shop then.", now)?.toISOString().slice(0, 10), "2027-01-05");
  assert.equal(returnDateOf("Returning 2027-01-07.", now)?.toISOString().slice(0, 10), "2027-01-07");
  assert.equal(returnDateOf("Thanks, we got your ticket #4412 and will answer soon.", now), null);
  assert.equal(returnDateOf("Back on 3 March 2029", now), null, "too far ahead");
  assert.equal(followupAfterAway(new Date("2027-01-04T00:00:00Z")).toISOString().slice(0, 10), "2027-01-06");
});

test("follow-up waits for a later 'not before' date, never earlier", () => {
  const base = { status: "sent", stage: "sent", followUps: 0, lastOutAt: new Date("2026-12-24T00:20:00Z"), replied: false, optOut: false, bounced: false, threaded: true };
  const dec29 = new Date("2026-12-29T00:00:00Z");
  assert.equal(followupState(base, dec29).kind, "due");
  const away = followupState({ ...base, notBefore: new Date("2027-01-06T04:00:00Z") }, dec29);
  assert.equal(away.kind, "wait");
  assert.equal(away.kind === "wait" && away.until.toISOString().slice(0, 10), "2027-01-06");
  assert.equal(followupState({ ...base, notBefore: new Date("2026-12-25T00:00:00Z") }, dec29).kind, "due");
});

test("replies from a helpdesk subdomain or another address in our thread find the prospect", () => {
  const ps = [
    { contactEmail: "contact@holdcom.com.au", leadData: { sent: { threadId: "t-holdcom" } } },
    { contactEmail: "info@other.com", leadData: { sent: { threadId: "t-other" } } },
  ];
  assert.equal(matchSender("notifications@restocked.holdcom.com.au", ps), ps[0]);
  assert.equal(matchSender("x@notholdcom.com.au", ps), null);
  assert.equal(matchThread("t-other", ps), ps[1]);
  assert.equal(matchThread("t-unknown", ps), null);
  assert.equal(matchThread(undefined, ps), null);
});

test("follow-ups: only the prospect's own preview link, and follow-up 1 must carry it when the first mail did not", () => {
  const PV = "https://gofitment.com/p/L3s4KIgAkrF_InbqgtW1UQ";
  const fu = `Hi Majestic team,\n\nBringing my note back up. I made a private preview of your own store with GoFitment added, so you can see the vehicle search on your pages:\n${PV}\n\nWorth a quick look?`;
  assert.deepEqual(followupProblems(fu, PV, true), []);
  assert.ok(followupProblems(fu).includes("contains a link"), "no preview stored: no link at all");
  const without = "Hi Majestic team,\n\nBringing my note back up. I can set up your first fitment import for you from your file this week if that helps you get started.\n\nWorth a quick look?";
  assert.ok(followupProblems(without, PV, true).includes("leaves out the preview link"));
  assert.deepEqual(followupProblems(without, PV, false), []);
  assert.ok(followupProblems(`${fu}\nhttps://apps.shopify.com/gofitment`, PV).includes("contains a link"));
  assert.match(followupSystem(["fact"], 1, { url: PV, inFirstEmail: false }), /exact link on its own line: https:\/\/gofitment\.com\/p\//);
  assert.match(followupSystem(["fact"], 1, null), /No links at all/);
});

import { bounceKind, daemonHolds, guardVerdict as guard2, mailHostVerdict } from "../lib/outreach/rules";

// Real shape of Gmail's notice, 29 Dec 2026 (customerservice@515i.com, info@trickedoutcustoms.com).
const DELAY_SUBJECT = "Delivery Status Notification (Delay)";
const DELAY_BODY = `** Delivery incomplete **

There was a temporary problem delivering your message to customerservice@515i.com. Gmail will retry for 67 more hours. You'll be notified if the delivery fails permanently.

Reporting-MTA: dns; googlemail.com
Final-Recipient: rfc822; customerservice@515i.com
Action: delayed
Status: 4.4.1`;

test("bounces: a Gmail Delay notice is delayed, not a bounce", () => {
  assert.equal(bounceKind(DELAY_SUBJECT, DELAY_BODY), "delayed");
  assert.equal(bounceKind(DELAY_SUBJECT, DELAY_BODY.replace(/\nReporting-MTA[\s\S]*$/, "")), "delayed"); // preview only
  assert.equal(bounceKind("Delivery Status Notification (Failure)", "Address not found\nYour message wasn't delivered to a@b.com"), "failed");
  assert.equal(bounceKind("Undelivered Mail Returned to Sender", "Final-Recipient: rfc822; a@b.com\nAction: failed\nStatus: 5.1.1"), "failed");
  assert.equal(bounceKind("Returned mail", "Status: 5.7.1 rejected"), "failed");
  assert.equal(bounceKind("Undeliverable: GoFitment", "Delivery has failed to these recipients"), "failed");
  assert.equal(bounceKind("Mail delivery problem", "something odd"), "failed"); // unclear: treated as a bounce, as before
});

test("bounces: a delay holds a follow-up only while the server still retries", () => {
  const sent = new Date("2026-12-29T18:17:00Z");
  assert.equal(daemonHolds(DELAY_SUBJECT, DELAY_BODY, "customerservice@515i.com", sent, new Date("2026-12-30T10:00:00Z")), true);
  assert.equal(daemonHolds(DELAY_SUBJECT, DELAY_BODY, "customerservice@515i.com", sent, new Date("2027-01-02T10:00:00Z")), false);
  assert.equal(daemonHolds(DELAY_SUBJECT, DELAY_BODY, "other@x.com", sent, new Date("2026-12-30T10:00:00Z")), false);
  assert.equal(daemonHolds("Delivery Status Notification (Failure)", "Address not found: customerservice@515i.com", "customerservice@515i.com", sent, new Date("2027-02-01T10:00:00Z")), true);
});

test("guard: two delays do not pause; two real bounces do", () => {
  const sends = (b: number) => Array.from({ length: 10 }, (_, i) => ({ bounced: i < b, unsubscribed: false }));
  assert.equal(guard2({ recent: sends(0), failuresInRow: 0, holdsInRow: 0, mailboxBroken: null }).pause, false);
  assert.equal(guard2({ recent: sends(2), failuresInRow: 0, holdsInRow: 0, mailboxBroken: null }).pause, true);
});

test("mail host: needs a real MX record", () => {
  assert.deepEqual(mailHostVerdict("515i.com", { mx: ["515i-com.mail.protection.outlook.com"] }), { ok: true, hosts: ["515i-com.mail.protection.outlook.com"] });
  const none = mailHostVerdict("trickedoutcustoms.com", { error: "ENODATA" });
  assert.equal(none.ok, false);
  assert.match(!none.ok ? none.reason : "", /domain cannot receive mail/);
  assert.equal(mailHostVerdict("x.com", { mx: [".", ""] }).ok, false); // null MX
  const t = mailHostVerdict("x.com", { error: "ETIMEOUT" });
  assert.equal(!t.ok && t.transient, true);
});
