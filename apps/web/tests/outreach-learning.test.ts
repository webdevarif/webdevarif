import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { mapsDoneReason, mapsQuery, mapsStateOf, MAPS_KEYWORDS, MAPS_PLACES, skipMapsHost } from "../lib/leads/maps-rules";
import { addLesson, angleScore, angleStats, EXPLORE_EACH, lessonFromReply, lessonsBlock, lessonsOf, pickAngle, type AngleStat } from "../lib/outreach/learning";

const st = (angle: AngleStat["angle"], sent: number, opened = 0, replied = 0, positive = 0): AngleStat => ({ angle, sent, opened, replied, positive });

describe("angles", () => {
  it("counts only known angles", () => {
    const s = angleStats([
      { angle: "preview", opened: true, replied: false, positive: false },
      { angle: "preview", opened: false, replied: true, positive: true },
      { angle: "nonsense", opened: true, replied: true, positive: true },
      { angle: undefined, opened: true, replied: false, positive: false },
    ]);
    assert.deepEqual(s.find((x) => x.angle === "preview"), st("preview", 2, 1, 1, 1));
    assert.equal(s.reduce((n, x) => n + x.sent, 0), 2);
  });
  it("tries every angle EXPLORE_EACH times first, least tried first", () => {
    assert.equal(pickAngle([], 0.1), "preview");
    assert.equal(pickAngle([st("preview", 1), st("question", 0), st("setup", 0)], 0.1), "question");
    assert.equal(pickAngle([st("preview", EXPLORE_EACH, 9, 3, 3), st("question", EXPLORE_EACH), st("setup", EXPLORE_EACH - 1)], 0.1), "setup");
    // Drafts waiting to go out count as tried: a new queue spreads over the angles.
    assert.equal(pickAngle([], 0.1, { preview: 1 }), "question");
    assert.equal(pickAngle([], 0.1, { preview: 1, question: 1 }), "setup");
  });
  it("then prefers the best and still tries others", () => {
    const s = [st("preview", 6, 1), st("question", 6, 4, 1), st("setup", 4)];
    assert.ok(angleScore(s[1]!) > angleScore(s[0]!));
    assert.equal(pickAngle(s, 0.2), "question");
    assert.equal(pickAngle(s, 0.9), "setup");
  });
  it("a positive reply beats many opens", () => {
    assert.ok(angleScore(st("setup", 5, 0, 1, 1)) > angleScore(st("preview", 5, 5)));
  });
});

describe("lessons", () => {
  const at = new Date("2026-12-31T10:00:00Z");
  it("comes from real replies only", () => {
    assert.match(lessonFromReply("no", "Catalogue of 50k SKUs is far bigger than the plan.", "x.com", at)!.text, /said no: Catalogue/);
    assert.equal(lessonFromReply("auto_reply", "Out of office", null, at), null);
    assert.equal(lessonFromReply("unsubscribe", "Stop", null, at), null);
    assert.equal(lessonFromReply("other", "The AI could not sort this reply; read it.", null, at), null);
  });
  it("keeps newest first, no duplicates, capped", () => {
    let l = addLesson([], { at: "1", text: "A store said no: too big", source: "reply" });
    l = addLesson(l, { at: "2", text: "A STORE said no: too big!", source: "reply" });
    assert.equal(l.length, 1);
    assert.equal(l[0]!.at, "2");
    assert.equal(l[0]!.text, "A store said no: too big");
    for (let i = 0; i < 40; i++) l = addLesson(l, { at: String(i), text: `lesson ${i}`, source: "analyst" });
    assert.equal(l.length, 25);
    assert.equal(l[0]!.text, "lesson 39");
  });
  it("reads config safely and makes a prompt block", () => {
    assert.deepEqual(lessonsOf(null), []);
    assert.deepEqual(lessonsOf({ lessons: [{ text: "x", at: "1", source: "owner" }, 5, null] }).length, 1);
    assert.equal(lessonsBlock([]), "");
    assert.match(lessonsBlock([{ at: "1", text: "Never pitch FTP sync", source: "owner" }]), /LESSONS[\s\S]*- Never pitch FTP sync/);
  });
});

describe("maps source", () => {
  it("walks every city with every keyword", () => {
    const n = MAPS_KEYWORDS.length * MAPS_PLACES.length;
    const seen = new Set(Array.from({ length: n }, (_, i) => JSON.stringify(mapsQuery(i))));
    assert.equal(seen.size, n);
    assert.deepEqual(mapsQuery(n), mapsQuery(0));
    assert.equal(mapsQuery(0).country, "United States");
  });
  it("skips chains, marketplaces and site builders", () => {
    for (const h of ["autozone.com", "www.oreillyauto.com", "shop.amazon.com", "foo.wixsite.com", "facebook.com", "4wheelparts.com"]) assert.equal(skipMapsHost(h), true, h);
    for (const h of ["bobsjeepparts.com", "texasoffroad.store"]) assert.equal(skipMapsHost(h), false, h);
    assert.equal(skipMapsHost(null), true);
  });
  it("resets the day counters and respects limits", () => {
    const s = mapsStateOf({ mapsLeads: { enabled: true, perDay: 99, day: "2026-12-30", added: 9, calls: 20, next: 7, seen: ["a.com"] } }, "2026-12-31");
    assert.equal(s.perDay, 30);
    assert.equal(s.added, 0);
    assert.equal(s.calls, 0);
    assert.equal(s.next, 7);
    assert.equal(mapsDoneReason(s), null);
    assert.equal(mapsDoneReason({ ...s, added: 30 }), "today's stores are in");
    assert.equal(mapsDoneReason({ ...s, calls: 20 }), "today's searches are used up");
    assert.equal(mapsDoneReason(mapsStateOf({}, "2026-12-31")), "off");
  });
});
