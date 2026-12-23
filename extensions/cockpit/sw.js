// Cockpit service worker: runs one collect job at a time, one page at a time.
// State lives in chrome.storage.local (the worker may stop between steps);
// chrome.alarms is the clock. It never clicks anything on a page and stops
// at the first captcha, login wall or odd page.
import { OWN_APPS, SETTINGS_DEFAULTS, reviewsUrl, todayKey } from "./shared.js";
import { extractReviewsPage } from "./extract.js";

const LOAD_TIMEOUT_MS = 90_000;
const STALE_MS = 3 * 60_000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  reconcile();
});

// ── storage helpers ─────────────────────────────────────────────────
async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...SETTINGS_DEFAULTS, ...(settings ?? {}) };
}
async function getJob() {
  return (await chrome.storage.local.get("job")).job ?? null;
}
async function setJob(patch) {
  const job = { ...(await getJob()), ...patch, updatedAt: Date.now() };
  await chrome.storage.local.set({ job });
  return job;
}
async function log(text, level = "info") {
  const { logLines = [] } = await chrome.storage.local.get("logLines");
  logLines.unshift({ at: Date.now(), text, level });
  await chrome.storage.local.set({ logLines: logLines.slice(0, 60) });
}
async function pagesToday() {
  const { daily } = await chrome.storage.local.get("daily");
  return daily && daily.date === todayKey() ? daily.pages : 0;
}
async function countPage() {
  const pages = (await pagesToday()) + 1;
  await chrome.storage.local.set({ daily: { date: todayKey(), pages } });
  return pages;
}
const rand = (a, b) => a + Math.random() * (b - a);

// ── CRM calls ───────────────────────────────────────────────────────
async function crm(path, init = {}) {
  const s = await getSettings();
  if (!s.apiKey) return { ok: false, status: 0, message: "No API key saved." };
  try {
    const res = await fetch(`${s.crmUrl.replace(/\/$/, "")}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.apiKey}`, ...(init.headers ?? {}) },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, status: res.status, message: body?.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, status: res.status, data: body.data };
  } catch (e) {
    return { ok: false, status: 0, message: `Cannot reach the CRM (${String(e?.message ?? e)})` };
  }
}

// ── job control ─────────────────────────────────────────────────────
async function badge(text, color = "#F25812") {
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}
function notify(title, message) {
  chrome.notifications.create({ type: "basic", iconUrl: "icons/128.png", title, message, requireInteraction: false, priority: 1 });
}

async function start({ handle, name, workspace }) {
  const cur = await getJob();
  if (cur && (cur.status === "running" || cur.status === "paused")) return { ok: false, message: "A collect job is already open. Stop it first." };
  if (OWN_APPS.includes(handle)) return { ok: false, message: "This is one of your own apps. Its reviewers are customers." };
  const s = await getSettings();
  if (!s.apiKey) return { ok: false, message: "Connect the CRM first." };
  if (!workspace) return { ok: false, message: "Pick a workspace." };
  if ((await pagesToday()) >= s.dailyPageCap) return { ok: false, message: `Today's limit of ${s.dailyPageCap} pages is used. Try tomorrow.` };

  // Store the job before the page loads, so its "complete" event is never missed.
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  await chrome.storage.local.set({
    job: {
      id: crypto.randomUUID(), handle, name: name || handle, workspace, page: 1, tabId: tab.id,
      status: "running", step: "loading", stepAt: Date.now(), nextAt: null, retries: 0,
      pages: 0, reviews: 0, inserted: 0, existing: 0, prospectsCreated: 0, knownPagesInRow: 0,
      startedAt: Date.now(), finishedAt: null, message: "Opening page 1", updatedAt: Date.now(),
    },
  });
  await chrome.tabs.update(tab.id, { url: reviewsUrl(handle, 1) });
  chrome.alarms.create("watchdog", { when: Date.now() + LOAD_TIMEOUT_MS });
  await badge("…");
  await log(`Started: ${name || handle} → ${workspace}`);
  return { ok: true };
}

async function pause(reason, detail = "") {
  await chrome.alarms.clear("next");
  await chrome.alarms.clear("watchdog");
  const job = await setJob({ status: "paused", step: "idle", message: `${reason}${detail ? `: ${detail}` : ""}` });
  await badge("!");
  await log(`Paused (${reason}) on page ${job.page}${detail ? `: ${detail}` : ""}`, "warn");
  notify("Cockpit paused", `${job.name}: ${reason}. Open the Cockpit panel to resume or stop.`);
}

async function resume() {
  const job = await getJob();
  if (!job || job.status !== "paused") return { ok: false, message: "Nothing to resume." };
  const s = await getSettings();
  if ((await pagesToday()) >= s.dailyPageCap) return { ok: false, message: `Today's limit of ${s.dailyPageCap} pages is used.` };
  await setJob({ status: "running", step: "waiting", nextAt: Date.now() + 2000, retries: 0, message: "Resuming" });
  chrome.alarms.create("next", { when: Date.now() + 2000 });
  await badge("…");
  await log("Resumed");
  return { ok: true };
}

async function stop(byUser = true) {
  await chrome.alarms.clear("next");
  await chrome.alarms.clear("watchdog");
  const job = await getJob();
  if (!job) return { ok: true };
  if (job.tabId != null) chrome.tabs.remove(job.tabId).catch(() => {});
  await setJob({ status: "stopped", step: "idle", tabId: null, finishedAt: Date.now(), message: byUser ? "Stopped by you" : "Stopped" });
  await badge("");
  await log("Stopped");
  return { ok: true };
}

async function finish(reason) {
  await chrome.alarms.clear("next");
  await chrome.alarms.clear("watchdog");
  const job = await getJob();
  await crm("/api/v1/outreach/reviews", {
    method: "POST",
    body: JSON.stringify({ workspace: job.workspace, app: { handle: job.handle, name: job.name }, page: job.pages, last: true, reviews: [] }),
  });
  if (job.tabId != null) chrome.tabs.remove(job.tabId).catch(() => {});
  await setJob({ status: "done", step: "idle", tabId: null, finishedAt: Date.now(), message: reason });
  await badge("");
  await log(`Done: ${job.name}. ${job.inserted} new reviews, ${job.prospectsCreated} new prospects. ${reason}`);
  notify("Cockpit finished", `${job.name}: ${job.inserted} new reviews, ${job.prospectsCreated} new prospects.`);
}

async function openPage() {
  const job = await getJob();
  if (!job || job.status !== "running") return;
  const url = reviewsUrl(job.handle, job.page);
  let tabOk = false;
  if (job.tabId != null) tabOk = await chrome.tabs.get(job.tabId).then(() => true, () => false);
  if (tabOk) await chrome.tabs.update(job.tabId, { url });
  else {
    const tab = await chrome.tabs.create({ url, active: false });
    await setJob({ tabId: tab.id });
  }
  await setJob({ step: "loading", stepAt: Date.now(), message: `Opening page ${job.page}` });
  chrome.alarms.create("watchdog", { when: Date.now() + LOAD_TIMEOUT_MS });
}

async function extractAndSend() {
  let job = await getJob();
  if (!job || job.status !== "running" || job.step !== "loading") return;
  job = await setJob({ step: "extracting", stepAt: Date.now() });
  await chrome.alarms.clear("watchdog");

  let result;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: job.tabId }, func: extractReviewsPage });
    result = r?.result;
  } catch (e) {
    return pause("could not read the page", String(e?.message ?? e).slice(0, 120));
  }
  if (!result) return pause("could not read the page");
  if (result.kind === "blocked") return pause(result.reason.replace(/_/g, " "), result.detail);

  const path = new URL(result.url).pathname;
  if (!path.startsWith(`/${job.handle}/reviews`)) return pause("unexpected page", path);

  const name = job.page === 1 && result.appName ? result.appName : job.name;
  const pagesUsed = await countPage();

  if (result.reviews.length) {
    const res = await crm("/api/v1/outreach/reviews", {
      method: "POST",
      body: JSON.stringify({ workspace: job.workspace, app: { handle: job.handle, name }, page: job.page, reviews: result.reviews }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        await stop(false);
        await log(`CRM refused the key: ${res.message}`, "error");
        notify("Cockpit stopped", `The CRM refused the key: ${res.message}`);
        return;
      }
      if (res.status === 400) return pause("CRM refused the data", res.message);
      // Network or server trouble: try this page again later, twice at most.
      if ((job.retries ?? 0) < 2) {
        await setJob({ step: "waiting", retries: (job.retries ?? 0) + 1, nextAt: Date.now() + 60_000, message: `CRM not reachable, retrying (${res.message})` });
        chrome.alarms.create("next", { when: Date.now() + 60_000 });
        return;
      }
      return pause("CRM not reachable", res.message);
    }
    const d = res.data;
    const allKnown = d.received > 0 && d.existing === d.received;
    job = await setJob({
      name, retries: 0, pages: job.pages + 1, reviews: job.reviews + result.reviews.length,
      inserted: job.inserted + d.inserted, existing: job.existing + d.existing,
      prospectsCreated: job.prospectsCreated + d.prospectsCreated,
      knownPagesInRow: allKnown ? job.knownPagesInRow + 1 : 0,
    });
    await log(`Page ${job.page}: ${result.reviews.length} reviews, ${d.inserted} new, ${d.prospectsCreated} new prospects`);
  } else {
    job = await setJob({ name, pages: job.pages + 1 });
  }

  if (!result.reviews.length || !result.hasNext) return finish("Reached the last page.");
  if (job.knownPagesInRow >= 2) return finish("Reached reviews collected earlier.");

  const s = await getSettings();
  if (pagesUsed >= s.dailyPageCap) return pause("daily limit reached", `${s.dailyPageCap} pages today`);

  const wait = Math.round(rand(Math.max(30, s.minDelaySec), Math.max(s.minDelaySec, s.maxDelaySec)) * 1000);
  await setJob({ page: job.page + 1, step: "waiting", nextAt: Date.now() + wait, message: `Next page in ${Math.round(wait / 1000)} s` });
  chrome.alarms.create("next", { when: Date.now() + wait });
}

// A page that never finished loading: retry once, then pause.
async function onWatchdog() {
  const job = await getJob();
  if (!job || job.status !== "running" || job.step !== "loading") return;
  if ((job.retries ?? 0) < 1) {
    await setJob({ retries: (job.retries ?? 0) + 1 });
    await log(`Page ${job.page} did not load, trying again`, "warn");
    return openPage();
  }
  return pause("page did not load", `page ${job.page}`);
}

// After the Mac slept or Chrome restarted: never trust a half-done step.
async function reconcile() {
  const job = await getJob();
  if (!job || job.status !== "running") return;
  const stale = Date.now() - (job.stepAt ?? 0) > STALE_MS;
  if (job.step === "waiting") {
    if (!job.nextAt || job.nextAt <= Date.now()) return openPage();
    chrome.alarms.create("next", { when: job.nextAt });
  } else if (stale) {
    await log("Interrupted (sleep or restart), reloading the current page", "warn");
    return openPage();
  }
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "next") openPage();
  if (a.name === "watchdog") onWatchdog();
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== "complete") return;
  const job = await getJob();
  if (!job || job.status !== "running" || job.step !== "loading" || job.tabId !== tabId) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !tab.url || tab.url === "about:blank") return;
  extractAndSend();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const job = await getJob();
  if (job && job.tabId === tabId && job.status === "running") {
    await setJob({ tabId: null });
    await pause("the collect tab was closed");
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    switch (msg?.type) {
      case "start": return start(msg);
      case "pause": await pause("paused by you"); return { ok: true };
      case "resume": return resume();
      case "stop": return stop(true);
      case "test": return crm("/api/v1/outreach/workspaces");
      case "collected": return crm("/api/v1/outreach/reviews");
      case "clearDone": {
        const job = await getJob();
        if (job && job.status !== "running" && job.status !== "paused") await chrome.storage.local.remove("job");
        return { ok: true };
      }
      default: return { ok: false, message: "Unknown message" };
    }
  })().then(reply, (e) => reply({ ok: false, message: String(e?.message ?? e) }));
  return true;
});

reconcile();
