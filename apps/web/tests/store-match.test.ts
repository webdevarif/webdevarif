import assert from "node:assert/strict";
import { test } from "node:test";

import {
  countryCode,
  detectFitmentApps,
  extractEmailsFromHtml,
  extractSocials,
  guessDomains,
  myshopifyFromName,
  nameMatchScore,
  nameTokens,
  pickOutreachEmail,
  readShopifySignals,
} from "../lib/leads/store-match";

test("name words drop legal and filler words", () => {
  assert.deepEqual(nameTokens("Scanlas ApS"), ["scanlas"]);
  assert.deepEqual(nameTokens("The Royal Portraits"), ["royal", "portraits"]);
  assert.deepEqual(nameTokens("Café Crème & Co. Ltd"), ["cafe", "creme"]);
  assert.deepEqual(nameTokens("Shop"), ["shop"]);
});

test("myshopify handles in review names", () => {
  assert.equal(myshopifyFromName("home-atelier-f31a"), "home-atelier-f31a.myshopify.com");
  assert.equal(myshopifyFromName("azejz4-rt"), "azejz4-rt.myshopify.com");
  assert.equal(myshopifyFromName("x-store.myshopify.com"), "x-store.myshopify.com");
  assert.equal(myshopifyFromName("Scanlas ApS"), null);
  assert.equal(myshopifyFromName("rock-solid"), null);
  assert.equal(myshopifyFromName("blue-bird-shop"), null);
});

test("free domain guesses", () => {
  const g = guessDomains("The Royal Portraits", "GB");
  assert.ok(g.includes("royalportraits.com"));
  assert.ok(g.includes("royal-portraits.com"));
  assert.ok(g.includes("royalportraits.co.uk"));
  assert.ok(g.length <= 10);
  assert.deepEqual(guessDomains("A!", null), []);
});

test("country names to codes", () => {
  assert.equal(countryCode("Denmark"), "DK");
  assert.equal(countryCode("United Kingdom"), "GB");
  assert.equal(countryCode("United States"), "US");
  assert.equal(countryCode("Türkiye"), "TR");
  assert.equal(countryCode("Narnia"), null);
  assert.equal(countryCode(null), null);
});

const STORE = `<!doctype html><html><head><title>Royal Portraits &amp; Co | Custom pet portraits</title>
<meta property="og:site_name" content="The Royal Portraits">
<script>var Shopify = Shopify || {};Shopify.shop = "royal-portraits-uk.myshopify.com";Shopify.country = "GB";
Shopify.currency = {"active":"GBP","rate":"1.0"};Shopify.theme = {"name":"Dawn"};</script>
<link href="//royalportraits.co.uk/cdn/shop/t/2/assets/base.css"></head><body>
<a href="https://www.facebook.com/theroyalportraits/">FB</a> <a href="https://www.facebook.com/sharer.php?u=x">share</a>
<a href="https://instagram.com/royalportraits?igsh=abc">IG</a> <a href="https://www.tiktok.com/@royalportraits">TT</a>
<a href="https://twitter.com/intent/tweet?text=x">tw</a>
<p>Questions? hello@royalportraits.co.uk or orders@royalportraits.co.uk</p>
<a href="mailto:Support@RoyalPortraits.co.uk">mail</a> <img src="logo@2x.png"> owner.private@gmail.com
</body></html>`;

test("Shopify markers", () => {
  const s = readShopifySignals(STORE);
  assert.equal(s.isShopify, true);
  assert.equal(s.myshopify, "royal-portraits-uk.myshopify.com");
  assert.equal(s.country, "GB");
  assert.equal(s.currency, "GBP");
  assert.equal(s.siteName, "The Royal Portraits");
  assert.equal(s.title, "Royal Portraits & Co | Custom pet portraits");
  assert.equal(s.passwordPage, false);
  assert.equal(readShopifySignals("<html><title>WordPress site</title></html>").isShopify, false);
});

test("name match", () => {
  const s = readShopifySignals(STORE);
  assert.equal(nameMatchScore("The Royal Portraits", { domain: "royalportraits.co.uk", ...s }), 1);
  assert.equal(nameMatchScore("Royal Portraits", { domain: "www.royalportraits.com", title: null, siteName: null, myshopify: null }), 1);
  assert.ok(nameMatchScore("Royal Pet Portraits", { domain: "x.com", ...s }) >= 0.66);
  assert.ok(nameMatchScore("Scanlas ApS", { domain: "royalportraits.co.uk", ...s }) < 0.5);
  // a short single word only counts as an exact domain or site name
  const vibe = { title: "Vibe Custom Shirts | Tees", siteName: "Vibe Custom Shirts", myshopify: null };
  assert.equal(nameMatchScore("Vibe", { domain: "vibecustomshirts.com", ...vibe }), 0);
  assert.equal(nameMatchScore("Vibe", { domain: "vibe.com", ...vibe }), 1);
  assert.equal(nameMatchScore("Vibe", { domain: "x.com", title: null, siteName: "Vibe", myshopify: null }), 1);
});

test("socials from the store's own links", () => {
  const so = extractSocials(STORE);
  assert.equal(so.facebook, "https://www.facebook.com/theroyalportraits");
  assert.equal(so.instagram, "https://instagram.com/royalportraits");
  assert.equal(so.tiktok, "https://www.tiktok.com/@royalportraits");
  assert.equal(so.x, undefined);
});

test("emails: written on the page only, best one for outreach", () => {
  const e = extractEmailsFromHtml(STORE);
  assert.ok(e.includes("hello@royalportraits.co.uk"));
  assert.ok(e.includes("support@royalportraits.co.uk"));
  assert.ok(!e.some((x) => x.includes("logo@2x")));
  assert.equal(pickOutreachEmail(e, "royalportraits.co.uk"), "hello@royalportraits.co.uk");
  assert.equal(pickOutreachEmail(["orders@a.com", "support@a.com"], "a.com"), "support@a.com");
  assert.equal(pickOutreachEmail(["orders@a.com", "noreply@a.com"], "a.com"), null);
  assert.equal(pickOutreachEmail(["jane@gmail.com", "sales@a.com"], "a.com"), "sales@a.com");
});

test("fitment apps already on the store", () => {
  assert.deepEqual(detectFitmentApps('<script src="https://client.convermax.com/x.js"></script>'), ["Convermax"]);
  assert.deepEqual(detectFitmentApps(STORE), []);
});

test("pasted text is sorted into site, socials and emails", async () => {
  const { parsePastedLinks } = await import("../lib/leads/store-match");
  const r = parsePastedLinks(`MMX Performance - Performance Car Parts UK
https://www.google.com/search?q=mmx+performance
www.mmxperformance.co.uk/collections/all, mmx-performance.myshopify.com
Facebook: https://m.facebook.com/mmxperformance/ insta https://www.instagram.com/mmx_performance?igsh=abc
tiktok.com/@mmxperf  contact: Sales@MMXPerformance.co.uk. https://apps.shopify.com/easysearch
https://wa.me/447000000 https://x.com/mmxperf logo.png`);
  assert.deepEqual(r.websites, ["https://mmxperformance.co.uk", "https://mmx-performance.myshopify.com"]);
  assert.equal(r.socials.facebook, "https://m.facebook.com/mmxperformance");
  assert.equal(r.socials.instagram, "https://www.instagram.com/mmx_performance");
  assert.equal(r.socials.tiktok, "https://tiktok.com/@mmxperf");
  assert.equal(r.socials.x, "https://x.com/mmxperf");
  assert.deepEqual(r.emails, ["sales@mmxperformance.co.uk"]);
  assert.ok(!r.websites.some((w) => /google|shopify\.com|wa\.me|mmxperformance\.co\.uk\./.test(w.replace("myshopify.com", ""))));
  assert.deepEqual(parsePastedLinks("nothing useful here").websites, []);
});

test("detects vFitz, PartsFinder, AutoFit and unnamed YMM forms", () => {
  assert.deepEqual(detectFitmentApps('<script src="https://vfitz.tirewheelconnect.com/whapi/shopify/faceshop/js"></script>'), ["vFitz"]);
  assert.deepEqual(detectFitmentApps('<script src="https://cdn.partsfindersoftware.com/x.js"></script>'), ["PartsFinder"]);
  assert.deepEqual(detectFitmentApps('<div data-ymm-init="1"></div>'), ["Other YMM search"]);
  assert.deepEqual(detectFitmentApps("<p>no search here</p>"), []);
});
