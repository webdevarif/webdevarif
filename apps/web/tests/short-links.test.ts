/**
 * Short link rules (pure).
 * Run: NODE_OPTIONS="--import ./tests/stub-server-only.mjs" pnpm exec tsx --test tests/short-links.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { isBotAgent, randomSlug, slugProblem, targetProblem, withUtm } from "../lib/links/rules";

test("slugs", () => {
  assert.equal(slugProblem("pin-landing-1"), null);
  assert.match(slugProblem("a")!, /2-100/);
  assert.match(slugProblem("Bad Slug")!, /lowercase/);
  assert.match(slugProblem("-x")!, /lowercase/);
  assert.match(slugProblem("dashboard")!, /reserved/);
  assert.match(randomSlug(), /^[a-z0-9]{6}$/);
});

test("targets", () => {
  assert.equal(targetProblem("https://surfacly.com/blog/x", ["webdevarif.com"]), null);
  assert.match(targetProblem("surfacly.com", [])!, /full link/);
  assert.match(targetProblem("javascript:alert(1)", [])!, /http/);
  assert.match(targetProblem("https://www.webdevarif.com/go/abc", ["webdevarif.com"])!, /already/);
  assert.equal(targetProblem("https://webdevarif.com/blog", ["webdevarif.com"]), null, "own site pages are fine");
});

test("bots vs people", () => {
  for (const ua of [
    "Pinterest/0.2 (+https://www.pinterest.com/bot.html)",
    "Mozilla/5.0 (compatible; Pinterestbot/1.0; +http://www.pinterest.com/bot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "WhatsApp/2.23.20.0",
    "curl/8.4.0",
    "python-requests/2.31",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
    "",
  ])
    assert.equal(isBotAgent(ua), true, ua);
  for (const ua of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 [Pinterest/Android]",
  ])
    assert.equal(isBotAgent(ua), false, ua);
});

test("utm tags", () => {
  assert.equal(withUtm("https://surfacly.com/blog/x", "pinterest", "pin1"), "https://surfacly.com/blog/x?utm_source=pinterest&utm_medium=social&utm_campaign=pin1");
  assert.equal(withUtm("https://a.com/?ref=1", "youtube", "v"), "https://a.com/?ref=1&utm_source=youtube&utm_medium=video&utm_campaign=v");
  assert.equal(withUtm("https://a.com/?utm_source=x", "pinterest", "s"), "https://a.com/?utm_source=x", "existing tags win");
  assert.equal(withUtm("https://a.com/", null, "s"), "https://a.com/", "no source, no tags");
  assert.equal(withUtm("https://a.com/#top", "email", "s"), "https://a.com/?utm_source=email&utm_medium=email&utm_campaign=s#top");
});
