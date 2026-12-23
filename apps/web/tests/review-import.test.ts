import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanReviewBatch, parseReviewDate, parseStars } from "../lib/crm/review-import";

const review = (over: Record<string, unknown> = {}) => ({
  reviewId: "2460349",
  storeName: "  Scanlas   ApS ",
  country: "Denmark",
  usage: "2 days using the app",
  stars: "5 out of 5 stars",
  date: "\n          December 13, 2026\n        ",
  body: "We started out with a custom solution.\n\n\n  To fully move over   to this app, we needed one feature.  ",
  developerReply: "Thank you!",
  ...over,
});
const batch = (over: Record<string, unknown> = {}) => ({
  workspace: "gofitment",
  app: { handle: "spec-compare", name: "Bear Specs & Comparison Tables" },
  page: 1,
  reviews: [review()],
  ...over,
});

test("dates as the App Store shows them", () => {
  assert.equal(parseReviewDate("December 13, 2026"), "2026-12-13");
  assert.equal(parseReviewDate(" May 5, 2025 "), "2025-05-05");
  assert.equal(parseReviewDate("Edited March 1, 2026"), "2026-03-01");
  assert.equal(parseReviewDate("2026-01-02"), "2026-01-02");
  assert.equal(parseReviewDate("yesterday"), null);
  assert.equal(parseReviewDate("Smarch 3, 2026"), null);
  assert.equal(parseReviewDate(null), null);
});

test("stars", () => {
  assert.equal(parseStars("5 out of 5 stars"), 5);
  assert.equal(parseStars("1 out of 5 stars"), 1);
  assert.equal(parseStars("great"), null);
});

test("a real review is cleaned", () => {
  const r = cleanReviewBatch(batch());
  assert.ok(r.ok);
  const c = r.batch.reviews[0]!;
  assert.equal(c.storeName, "Scanlas ApS");
  assert.equal(c.reviewedOn, "2026-12-13");
  assert.equal(c.rating, 5);
  assert.equal(c.body, "We started out with a custom solution.\n\nTo fully move over to this app, we needed one feature.");
  assert.equal(r.batch.app.handle, "spec-compare");
  assert.equal(r.batch.dropped, 0);
});

test("empty store names and repeats in one batch are dropped, not stored", () => {
  const r = cleanReviewBatch(batch({ reviews: [review(), review(), review({ reviewId: "9", storeName: "   " })] }));
  assert.ok(r.ok);
  assert.equal(r.batch.reviews.length, 1);
  assert.equal(r.batch.dropped, 2);
});

test("own apps are refused: their reviewers are customers", () => {
  for (const handle of ["gofitment", "table-pilot", "surfacly", "GoFitment"]) {
    const r = cleanReviewBatch(batch({ app: { handle, name: "x" } }));
    assert.equal(r.ok, false, handle);
  }
});

test("bad input is refused with a reason", () => {
  assert.equal(cleanReviewBatch(batch({ app: { handle: "apps.shopify.com/x" } })).ok, false);
  assert.equal(cleanReviewBatch(batch({ reviews: [review({ reviewId: "abc" })] })).ok, false);
  assert.equal(cleanReviewBatch(batch({ workspace: "" })).ok, false);
  assert.equal(cleanReviewBatch(batch({ reviews: Array.from({ length: 51 }, (_, i) => review({ reviewId: String(i) })) })).ok, false);
  assert.equal(cleanReviewBatch("nope").ok, false);
});
