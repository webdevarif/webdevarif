// Shared by the service worker and the side panel. No network or DOM here.

export const CRM_ADDRESSES = [
  { url: "https://webdevarif.com", label: "webdevarif.com" },
  { url: "http://localhost:3000", label: "Staging (this Mac)" },
];

/** Our own apps: their reviewers are our customers, never outreach. The CRM refuses them too. */
export const OWN_APPS = ["gofitment", "table-pilot", "surfacly"];

export const SETTINGS_DEFAULTS = {
  crmUrl: "https://webdevarif.com",
  apiKey: "",
  workspace: "",
  minDelaySec: 30,
  maxDelaySec: 60,
  dailyPageCap: 80,
};

/** "https://apps.shopify.com/spec-compare/reviews?page=2" → "spec-compare". Null when not an app page. */
export function appHandleFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname !== "apps.shopify.com") return null;
    const first = u.pathname.split("/").filter(Boolean)[0] ?? "";
    const reserved = ["categories", "collections", "search", "partners", "stories", "login", "browse", "app-groups", "sitemap", "compare"];
    if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(first) || reserved.includes(first)) return null;
    return first;
  } catch {
    return null;
  }
}

export function reviewsUrl(handle, page) {
  return `https://apps.shopify.com/${handle}/reviews?sort_by=newest&page=${page}`;
}

export function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}
