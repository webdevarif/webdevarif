/**
 * Upload schedule, pure parts.
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/video-schedule.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTitle, formatOf, platformOf, stateOf, youtubeIdOf } from "../lib/crm/video-schedule";

const item = (p: Record<string, unknown>) => ({ status: "todo", publishStatus: null, externalUrl: null, scheduledAt: new Date("2027-01-02T14:00:00Z"), ...p }) as never;

test("youtube ids from every link shape", () => {
  assert.equal(youtubeIdOf("https://www.youtube.com/watch?v=y5krVQLyYbI"), "y5krVQLyYbI");
  assert.equal(youtubeIdOf("https://youtube.com/shorts/KLGSX8twB8I"), "KLGSX8twB8I");
  assert.equal(youtubeIdOf("https://youtu.be/A4gm4erZwso?t=3"), "A4gm4erZwso");
  assert.equal(youtubeIdOf("https://www.facebook.com/reel/123"), null);
  assert.equal(youtubeIdOf(null), null);
});

test("titles: platform, format, clean title", () => {
  assert.deepEqual(cleanTitle("YT Short · EP01-S5 · How 911 finds a cell phone"), { title: "How 911 finds a cell phone", code: "EP01-S5" });
  assert.deepEqual(cleanTitle("FB · D07 · সিজদায় সব গুনাহ মাফের দুআ"), { title: "সিজদায় সব গুনাহ মাফের দুআ", code: "D07" });
  assert.deepEqual(cleanTitle("EP06 · What Changes at the Checkout"), { title: "EP06 · What Changes at the Checkout", code: null });
  assert.equal(platformOf({ channel: null, title: "FB Reel · x · y" } as never), "facebook");
  assert.equal(platformOf({ channel: "youtube", title: "x" } as never), "youtube");
  assert.equal(formatOf("YT Short · a · b", "youtube"), "short");
  assert.equal(formatOf("FB Reel · a · b", "facebook"), "reel");
  assert.equal(formatOf("YT · D06 · x", "youtube"), "long");
});

test("state: YouTube's own word wins, then the calendar", () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  assert.equal(stateOf(item({}), undefined, now), "planned");
  assert.equal(stateOf(item({ externalUrl: "https://youtu.be/A4gm4erZwso" }), undefined, now), "uploaded");
  assert.equal(stateOf(item({ externalUrl: "https://youtu.be/A4gm4erZwso" }), { privacy: "private", publishAt: "2027-01-02T14:00:00Z", uploadStatus: "processed" }, now), "scheduled");
  assert.equal(stateOf(item({ externalUrl: "https://youtu.be/A4gm4erZwso" }), { privacy: "public", publishAt: null, uploadStatus: "processed" }, now), "live");
  assert.equal(stateOf(item({ externalUrl: "https://youtu.be/A4gm4erZwso" }), { privacy: "private", publishAt: null, uploadStatus: "processed" }, now), "uploaded");
  assert.equal(stateOf(item({ publishStatus: "scheduled" }), undefined, now), "scheduled");
  assert.equal(stateOf(item({ publishStatus: "failed" }), undefined, now), "failed");
  assert.equal(stateOf(item({ publishStatus: "published" }), undefined, now), "live");
});
