import assert from "node:assert/strict";
import { test } from "node:test";

import { insightValue, mergePosts, splitScheduled, videoViews } from "../lib/crm/facebook";

const reel = { id: "v1", description: "Will it fit my truck?", created_time: "2026-12-17T16:08:45+0000", permalink_url: "/reel/v1/", length: 35, views: 8, picture: "p.jpg", likes: { summary: { total_count: 2 } }, comments: { summary: { total_count: 1 } } };
const video = { id: "v2", title: "Install guide", created_time: "2026-12-10T10:00:00+0000", permalink_url: "/gofitment/videos/v2/", views: 40 };

test("full post list: video posts carry their play count, reels outside the list are added, newest first", () => {
  const posts = [
    { id: "pg_1", message: "Fits badge", created_time: "2026-12-23T04:00:51+0000", permalink_url: "https://www.facebook.com/x/posts/1", full_picture: "f.jpg", status_type: "added_photos", shares: { count: 3 }, reactions: { summary: { total_count: 5 } }, comments: { summary: { total_count: 2 } }, attachments: { data: [{ media_type: "photo", target: { id: "ph1" } }] }, insights: { data: [{ name: "post_media_view", values: [{ value: 120 }] }] } },
    { id: "pg_2", message: "Watch the guide", created_time: "2026-12-11T10:00:00+0000", status_type: "added_video", reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 0 } }, attachments: { data: [{ media_type: "video", target: { id: "v2" } }] } },
  ];
  const { rows, insights } = mergePosts(posts, [reel, video], [{ id: "ph1", created_time: "2026-12-23T04:00:51+0000" }]);
  assert.equal(insights, true);
  assert.deepEqual(rows.map((r) => [r.id, r.kind, r.views, r.reactions, r.comments, r.shares]), [
    ["pg_1", "photo", 120, 5, 2, 3],
    ["v1", "reel", 8, 2, 1, null],
    ["pg_2", "video", 40, 1, 0, 0],
  ]);
  assert.equal(rows[1]!.url, "https://www.facebook.com/reel/v1/");
  assert.equal(videoViews(rows), 48, "only video and reel plays count as video plays");
});

test("older connection (no post list): photos and videos are listed, views of photos unknown", () => {
  const { rows, insights } = mergePosts([], [reel], [
    { id: "ph1", created_time: "2026-12-23T04:00:51+0000", link: "https://www.facebook.com/photo.php?fbid=ph1", name: "Fits badge", images: [{ source: "big.jpg", width: 1080 }, { source: "small.jpg", width: 320 }, { source: "tiny.jpg", width: 130 }], likes: { summary: { total_count: 4 } } },
  ]);
  assert.equal(insights, false);
  assert.deepEqual(rows.map((r) => [r.kind, r.views, r.reactions, r.thumb]), [
    ["photo", null, 4, "small.jpg"],
    ["reel", 8, 2, "p.jpg"],
  ]);
});

test("Page Insights: a missing or empty metric is null, never 0", () => {
  assert.equal(insightValue(undefined, "post_media_view"), null);
  assert.equal(insightValue([], "post_media_view"), null);
  assert.equal(insightValue([{ name: "post_media_view", values: [] }], "post_media_view"), null);
  assert.equal(insightValue([{ name: "post_media_view", values: [{ value: 0 }] }], "post_media_view"), 0);
});

test("Reels scheduled in Meta Business Suite (published: false) stay out of the list", () => {
  const vids = [
    { id: "a", created_time: "2026-12-26T14:00:00+0000", published: true, views: 18 },
    { id: "b", created_time: "2026-12-24T18:34:00+0000", published: false, views: 0 },
    { id: "c", created_time: "2026-12-24T14:00:00+0000", views: 336 },
  ];
  const { live, later } = splitScheduled(vids);
  assert.deepEqual(live.map((v) => v.id), ["a", "c"]);
  assert.deepEqual(later.map((v) => v.id), ["b"]);
});
