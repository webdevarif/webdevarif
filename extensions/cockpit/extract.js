// Runs inside the App Store reviews page (chrome.scripting.executeScript).
// Self-contained: it may not use imports or outer variables. Reads only;
// it never clicks. "Show more" is a CSS clamp: the full text is in the page.
export function extractReviewsPage() {
  const title = document.title || "";
  const blocked =
    /just a moment|verify you are human|security check|access denied|too many requests|are you a robot/i.test(title) ||
    document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], iframe[src*="arkoselabs"], #cf-turnstile, .cf-turnstile, .g-recaptcha',
    );
  if (blocked) return { kind: "blocked", reason: "captcha", detail: title.slice(0, 120) };
  if (location.hostname !== "apps.shopify.com") return { kind: "blocked", reason: "unexpected_redirect", detail: location.hostname };
  if (document.querySelector('input[type="password"]')) return { kind: "blocked", reason: "login_wall", detail: title.slice(0, 120) };

  const text = (el) => (el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const paragraphs = (el) => {
    if (!el) return "";
    const ps = [...el.querySelectorAll("p")].map(text).filter(Boolean);
    return ps.length ? ps.join("\n\n") : text(el);
  };

  const nodes = [...document.querySelectorAll("[data-merchant-review]")];
  const reviews = [];
  for (const n of nodes) {
    const reviewId = n.getAttribute("data-review-content-id") || "";
    const starsEl = n.querySelector('[aria-label*="out of 5 stars"]');
    let date = "";
    if (starsEl && starsEl.parentElement) {
      for (const c of starsEl.parentElement.children) {
        if (c !== starsEl && /\d{4}/.test(text(c))) date = text(c);
      }
    }
    const bodyEl = [...n.querySelectorAll("[data-truncate-content-copy]")].find((e) => !e.closest("[data-merchant-review-reply]"));
    const replyEl = n.querySelector("[data-merchant-review-reply] [data-truncate-content-copy]");
    const storeEl = n.querySelector("span[title]");
    let country = "";
    let usage = "";
    const header = storeEl ? storeEl.closest("div") : null;
    const meta = header ? header.parentElement : null;
    if (meta) {
      for (const c of meta.children) {
        if (c === header) continue;
        const t = text(c);
        if (!t) continue;
        if (/using the app/i.test(t)) usage = t;
        else if (!country) country = t;
      }
    }
    reviews.push({
      reviewId,
      storeName: storeEl ? storeEl.getAttribute("title") || text(storeEl) : "",
      country,
      usage,
      stars: starsEl ? starsEl.getAttribute("aria-label") : "",
      date,
      body: paragraphs(bodyEl),
      developerReply: paragraphs(replyEl),
    });
  }

  if (!nodes.length && !/Shopify App Store/i.test(title)) {
    return { kind: "blocked", reason: "unexpected_page", detail: title.slice(0, 120) };
  }
  const h1 = text(document.querySelector("h1"));
  return {
    kind: "ok",
    url: location.href,
    appName: h1 || title.replace(/^Reviews:\s*/, "").replace(/\s*\|\s*Shopify App Store\s*$/, ""),
    reviews: reviews.filter((r) => r.reviewId),
    hasNext: !!document.querySelector('a[rel="next"]'),
  };
}
