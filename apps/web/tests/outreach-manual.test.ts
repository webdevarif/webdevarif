/**
 * Hand-written drafts, win-backs and "do not contact" (pure rules).
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/outreach-manual.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_MANUAL_FOLLOWUPS,
  WINBACK_DAILY_CAP,
  allowedPrices,
  isEnglish,
  isManualFlow,
  kindOf,
  manualDraftProblems,
  manualFactsSystem,
  manualFollowupDue,
  manualFollowupSystem,
  optOutScopeFor,
  suppressionHit,
  textToHtml,
  winbackBlocker,
  type ManualDraftInput,
} from "../lib/outreach/manual-rules";

const words = (n: number, w = "parts") => Array.from({ length: n }, () => w).join(" ");

const fr: ManualDraftInput = {
  kind: "followup",
  subject: "Votre boutique et GoFitment",
  body: `Bonjour l'équipe Desjardins,\n\nJe reviens vers vous au sujet de mon courriel du 6 décembre. ${words(30, "recherche")}\n\nArif peut faire le premier import pour vous si vous envoyez votre fichier. Le plan Growth est à $49 par mois.`,
  language: "fr",
  winback: true,
  threaded: false,
};

test("a clean French win-back follow-up passes the word rules", () => {
  assert.deepEqual(manualDraftProblems(fr), []);
});

test("prices: win-backs may name the real plans, cold mails only $19", () => {
  assert.deepEqual(allowedPrices(true), [14, 19, 49]);
  assert.deepEqual(allowedPrices(false), [19]);
  assert.ok(manualDraftProblems({ ...fr, winback: false }).some((p) => p.startsWith("price not allowed: $49")));
  assert.ok(manualDraftProblems({ ...fr, body: fr.body.replace("$49", "99 $") }).some((p) => p.startsWith("price not allowed: $99")));
});

test("a follow-up with no known thread needs a subject; a threaded one does not", () => {
  assert.ok(manualDraftProblems({ ...fr, subject: null }).some((p) => p.startsWith("needs a subject")));
  assert.deepEqual(manualDraftProblems({ ...fr, subject: null, threaded: true }), []);
  assert.ok(manualDraftProblems({ ...fr, kind: "first", subject: null, body: `${fr.body} ${words(20)}` }).includes("needs a subject"));
});

test("unbuilt features, rival names, review mentions and signatures are caught in any language", () => {
  assert.ok(manualDraftProblems({ ...fr, body: `${fr.body} Synchronisation FTP automatique.` }).some((p) => p.includes("does not have yet")));
  assert.ok(manualDraftProblems({ ...fr, body: `${fr.body} Mieux que Convermax.` }).includes("names another app"));
  assert.ok(manualDraftProblems({ ...fr, body: `${fr.body}\n\nCordialement,\nArif` }).some((p) => p.startsWith("signs the email")));
  assert.ok(manualDraftProblems({ ...fr, language: "en", body: `${fr.body}\n\nBest regards,\nArif` }).some((p) => p.startsWith("signs the email")));
});

test("links: only the store's preview, and the listing for first mails and win-backs", () => {
  const listing = `${fr.body}\nhttps://apps.shopify.com/gofitment`;
  assert.deepEqual(manualDraftProblems({ ...fr, body: listing }), []);
  assert.ok(manualDraftProblems({ ...fr, winback: false, body: listing.replace("$49", "$19") }).some((p) => p.startsWith("link not allowed")));
  assert.ok(manualDraftProblems({ ...fr, body: `${fr.body}\nhttps://gofitment.com/pricing` }).some((p) => p.startsWith("link not allowed")));
  const pv = "https://gofitment.com/p/WKxL9uxa3G38O5EdEEVRvg";
  assert.deepEqual(manualDraftProblems({ ...fr, previewUrl: pv, body: `${fr.body}\n${pv}` }), []);
  assert.ok(manualDraftProblems({ ...fr, previewUrl: pv, body: `${fr.body}\n${pv}\nhttps://apps.shopify.com/gofitment` }).includes("more than one link"));
});

test("length and language code are checked", () => {
  assert.ok(manualDraftProblems({ ...fr, body: "Bonjour, un petit mot." }).some((p) => p.startsWith("length")));
  assert.ok(manualDraftProblems({ ...fr, kind: "first", body: words(260) }).some((p) => p.startsWith("length")));
  assert.ok(manualDraftProblems({ ...fr, language: "french" }).some((p) => p.startsWith("unknown language")));
  assert.equal(isEnglish("en"), true);
  assert.equal(isEnglish("en-GB"), true);
  assert.equal(isEnglish("fr"), false);
});

test("the facts check prompt names the language and allows the win-back fact", () => {
  const sys = manualFactsSystem(["GoFitment is a Shopify app."], { language: "fr", kind: "followup", winback: true });
  assert.match(sys, /written in French/);
  assert.match(sys, /installed GoFitment before/);
  assert.match(sys, /\$49/);
  assert.doesNotMatch(manualFactsSystem(["x"], { language: "de", kind: "first", winback: false }), /\$49/);
});

test("win-backs go only on Arif's click", () => {
  assert.equal(winbackBlocker("winback", "owner"), null);
  assert.ok(winbackBlocker("winback", "mcp"));
  assert.ok(winbackBlocker("winback", "auto"));
  assert.equal(winbackBlocker("cold", "mcp"), null);
  assert.equal(WINBACK_DAILY_CAP, 3);
});

test("prospect type and manual flow", () => {
  assert.equal(kindOf({ kind: "winback" }), "winback");
  assert.equal(kindOf({}), "cold");
  assert.equal(kindOf(null), "cold");
  assert.equal(isManualFlow({}), true, "added by hand: no AI fit check");
  assert.equal(isManualFlow({ fit: { fit: "good" } }), false, "lead pipeline row");
  assert.equal(isManualFlow({ fit: { fit: "good" }, kind: "winback" }), true);
});

test("do not contact: a company address blocks its domain and store, a free mailbox only itself", () => {
  assert.equal(optOutScopeFor("info@desjardinsmarine.com", null), "domain");
  assert.equal(optOutScopeFor("bob@gmail.com", null), "address");
  assert.equal(optOutScopeFor("bob@gmail.com", "https://bobsparts.com"), "domain", "the store host can still be blocked");
  assert.equal(optOutScopeFor("info@desjardinsmarine.com", null, "address"), "address");

  const rows = [
    { email: "info@desjardinsmarine.com", website: "https://boutique.desjardinsmarine.com", scope: "domain" },
    { email: "bob@gmail.com", website: null, scope: "address" },
  ];
  assert.match(suppressionHit({ email: "info@desjardinsmarine.com" }, rows)!, /asked not to be contacted/);
  assert.match(suppressionHit({ email: "sales@desjardinsmarine.com" }, rows)!, /desjardinsmarine\.com/);
  assert.match(suppressionHit({ email: "x@shop.desjardinsmarine.com" }, rows)!, /desjardinsmarine\.com/, "subdomain mail");
  assert.match(suppressionHit({ email: "owner@hotmail.com", website: "boutique.desjardinsmarine.com" }, rows)!, /store/);
  assert.equal(suppressionHit({ email: "alice@gmail.com" }, rows), null, "never the whole of gmail.com");
  assert.match(suppressionHit({ email: "BOB@gmail.com" }, rows)!, /bob@gmail\.com/);
  assert.equal(suppressionHit({ email: "info@otherstore.com", website: "otherstore.com" }, rows), null);
  assert.equal(suppressionHit({ email: "info@notdesjardinsmarine.com" }, rows), null, "a look-alike domain is not blocked");
});

test("follow-up drafts for manual prospects: when due, once per due date, never sent", () => {
  const now = new Date("2026-12-29T10:00:00Z");
  const base = { status: "sent", manualFlow: true, hasEmail: true, nextFollowUpAt: new Date("2026-12-29T04:00:00Z"), followUps: 0, replied: false, optOut: false, bounced: false, pendingDraft: false, draftedFor: null, triedAt: null };
  assert.equal(manualFollowupDue(base, now), true);
  assert.equal(manualFollowupDue({ ...base, manualFlow: false }, now), false, "lead-pipeline rows use the automatic engine");
  assert.equal(manualFollowupDue({ ...base, nextFollowUpAt: new Date("2026-12-30T04:00:00Z") }, now), false);
  assert.equal(manualFollowupDue({ ...base, replied: true }, now), false);
  assert.equal(manualFollowupDue({ ...base, optOut: true }, now), false);
  assert.equal(manualFollowupDue({ ...base, pendingDraft: true }, now), false);
  assert.equal(manualFollowupDue({ ...base, followUps: MAX_MANUAL_FOLLOWUPS }, now), false);
  assert.equal(manualFollowupDue({ ...base, draftedFor: base.nextFollowUpAt.toISOString() }, now), false, "discarded or written: not again for the same day");
  assert.equal(manualFollowupDue({ ...base, triedAt: new Date("2026-12-29T08:00:00Z") }, now), false, "AI failed 2 h ago: wait");
  assert.equal(manualFollowupDue({ ...base, triedAt: new Date("2026-12-29T02:00:00Z") }, now), true);
  assert.equal(manualFollowupDue({ ...base, status: "lost" }, now), false);
});

test("the follow-up writer keeps the earlier mail's language and the win-back facts", () => {
  const sys = manualFollowupSystem(["GoFitment is a Shopify app."], 1, { winback: true, threaded: false });
  assert.match(sys, /SAME LANGUAGE/);
  assert.match(sys, /used GoFitment before/);
  assert.match(sys, /short subject/);
  assert.match(manualFollowupSystem(["x"], 2, { winback: false, threaded: true }), /No links/);
});

test("text to HTML escapes and links", () => {
  const h = textToHtml("Hi <team>,\n\nSee https://apps.shopify.com/gofitment.\n\nArif");
  assert.match(h, /&lt;team&gt;/);
  assert.match(h, /<a href="https:\/\/apps\.shopify\.com\/gofitment">/);
  assert.equal((h.match(/<p /g) ?? []).length, 3);
});
