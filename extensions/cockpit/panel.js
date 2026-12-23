import { CRM_ADDRESSES, OWN_APPS, SETTINGS_DEFAULTS, appHandleFromUrl } from "./shared.js";

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);

let settings = { ...SETTINGS_DEFAULTS };
let connected = false;
let target = null; // { handle, name }
let ticker = null;

async function loadSettings() {
  const { settings: s } = await chrome.storage.local.get("settings");
  settings = { ...SETTINGS_DEFAULTS, ...(s ?? {}) };
}
async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  await chrome.storage.local.set({ settings });
}

// ── connection ──────────────────────────────────────────────────────
function showSettings(show) {
  $("settingsCard").hidden = !show;
  $("collectCard").hidden = show || !connected;
}

function fillAddressSelect() {
  const sel = $("crmUrl");
  sel.innerHTML = "";
  for (const a of CRM_ADDRESSES) {
    const o = document.createElement("option");
    o.value = a.url;
    o.textContent = a.label;
    sel.append(o);
  }
  sel.value = settings.crmUrl;
}

async function testConnection() {
  const r = await send({ type: "test" });
  connected = !!r?.ok;
  const conn = $("conn");
  conn.className = `conn ${connected ? "on" : "off"}`;
  conn.textContent = connected ? `Connected to ${new URL(settings.crmUrl).host}` : "Not connected";
  if (connected) {
    const sel = $("workspace");
    sel.innerHTML = "";
    for (const w of r.data.workspaces) {
      const o = document.createElement("option");
      o.value = w.slug;
      o.textContent = w.name;
      sel.append(o);
    }
    const keep = r.data.workspaces.some((w) => w.slug === settings.workspace);
    sel.value = keep ? settings.workspace : (r.data.workspaces.find((w) => w.slug === "gofitment")?.slug ?? r.data.workspaces[0]?.slug ?? "");
    if (!keep) await saveSettings({ workspace: sel.value });
    loadCollected();
  }
  return r;
}

$("openSettings").addEventListener("click", () => {
  fillAddressSelect();
  $("apiKey").value = "";
  $("apiKey").placeholder = settings.apiKey ? "Saved. Paste a new key to replace it." : "tm_…";
  $("settingsMsg").hidden = true;
  showSettings(true);
});
$("cancelSettings").addEventListener("click", () => showSettings(!connected));
$("saveSettings").addEventListener("click", async () => {
  const key = $("apiKey").value.trim();
  await saveSettings({ crmUrl: $("crmUrl").value, ...(key ? { apiKey: key } : {}) });
  $("apiKey").value = "";
  const r = await testConnection();
  const m = $("settingsMsg");
  m.hidden = false;
  m.className = `msg ${r?.ok ? "ok" : "err"}`;
  m.textContent = r?.ok ? `Connected. Key "${r.data.key}".` : r?.message ?? "Could not connect.";
  if (r?.ok) setTimeout(() => showSettings(false), 700);
  refreshTarget();
});

$("workspace").addEventListener("change", (e) => saveSettings({ workspace: e.target.value }));

// ── which app ───────────────────────────────────────────────────────
async function refreshTarget() {
  const manual = $("manual").value.trim();
  let handle = null;
  let name = null;
  if (manual) {
    handle = appHandleFromUrl(manual.startsWith("http") ? manual : `https://apps.shopify.com/${manual}`);
  } else {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    handle = tab?.url ? appHandleFromUrl(tab.url) : null;
    if (handle && tab.title) name = tab.title.replace(/^Reviews:\s*/, "").replace(/\s*\|\s*Shopify App Store\s*$/, "").split(" - ")[0].trim();
  }
  target = handle ? { handle, name: name || handle } : null;
  const box = $("appBox");
  box.innerHTML = "";
  if (!target) {
    box.innerHTML = '<div class="muted">Open a competitor\'s app in the Shopify App Store, or paste its link below.</div>';
  } else {
    const n = document.createElement("div");
    n.className = "name";
    n.textContent = target.name;
    const h = document.createElement("div");
    h.className = "handle";
    h.textContent = `apps.shopify.com/${target.handle}`;
    box.append(n, h);
    if (OWN_APPS.includes(target.handle)) {
      const w = document.createElement("div");
      w.className = "warn";
      w.textContent = "This is your own app. Its reviewers are customers, so it cannot be collected.";
      box.append(w);
    }
  }
  updateStartButton();
}

$("manual").addEventListener("input", refreshTarget);
chrome.tabs.onActivated.addListener(refreshTarget);
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.status === "complete" || info.url) refreshTarget();
});

let currentJob = null;
function updateStartButton() {
  const busy = currentJob && (currentJob.status === "running" || currentJob.status === "paused");
  $("startBtn").disabled = !connected || !target || OWN_APPS.includes(target?.handle) || !!busy || !$("workspace").value;
}

$("startBtn").addEventListener("click", async () => {
  $("startBtn").disabled = true;
  const r = await send({ type: "start", handle: target.handle, name: target.name, workspace: $("workspace").value });
  if (!r?.ok) {
    alertLine(r?.message ?? "Could not start.");
    updateStartButton();
  }
});

function alertLine(text) {
  const p = document.createElement("p");
  p.className = "msg err";
  p.textContent = text;
  $("collectCard").append(p);
  setTimeout(() => p.remove(), 6000);
}

// ── job card ────────────────────────────────────────────────────────
const STATUS_LABEL = { running: "Running", paused: "Paused", done: "Finished", stopped: "Stopped" };

function renderJob(job) {
  currentJob = job;
  updateStartButton();
  const card = $("jobCard");
  if (!job) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("jobName").textContent = job.name;
  const st = $("jobStatus");
  st.textContent = STATUS_LABEL[job.status] ?? job.status;
  st.className = `chip ${job.status}`;
  $("sPages").textContent = job.pages;
  $("sReviews").textContent = job.reviews;
  $("sNew").textContent = job.prospectsCreated;
  $("sKnown").textContent = job.existing;
  $("pauseBtn").hidden = job.status !== "running";
  $("resumeBtn").hidden = job.status !== "paused";
  $("stopBtn").hidden = !(job.status === "running" || job.status === "paused");
  $("clearBtn").hidden = job.status === "running" || job.status === "paused";
  $("openOutreach").href = `${settings.crmUrl.replace(/\/$/, "")}/dashboard/workspaces/${job.workspace}/outreach`;
  renderJobMessage();
}

function renderJobMessage() {
  const job = currentJob;
  if (!job) return;
  let text = job.message ?? "";
  if (job.status === "running" && job.step === "waiting" && job.nextAt) {
    const s = Math.max(0, Math.round((job.nextAt - Date.now()) / 1000));
    text = `Page ${job.page} in ${s} s`;
  } else if (job.status === "running" && (job.step === "loading" || job.step === "extracting")) {
    text = `Reading page ${job.page}…`;
  }
  $("jobMsg").textContent = text;
}

$("pauseBtn").addEventListener("click", () => send({ type: "pause" }));
$("resumeBtn").addEventListener("click", async () => {
  const r = await send({ type: "resume" });
  if (!r?.ok) $("jobMsg").textContent = r?.message ?? "Could not resume.";
});
$("stopBtn").addEventListener("click", () => send({ type: "stop" }));
$("clearBtn").addEventListener("click", async () => {
  await send({ type: "clearDone" });
  loadCollected();
});

// ── lists ───────────────────────────────────────────────────────────
async function loadCollected() {
  const r = await send({ type: "collected" });
  const ul = $("collected");
  ul.innerHTML = "";
  const apps = r?.ok ? r.data.apps : [];
  $("collectedCard").hidden = !apps.length;
  for (const a of apps.slice(0, 15)) {
    const li = document.createElement("li");
    const t = document.createElement("span");
    t.className = "t";
    t.textContent = a.appName ?? a.appHandle;
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = `${a.reviews} reviews · ${a.stores} stores`;
    li.append(t, n);
    ul.append(li);
  }
}

function renderLog(lines = []) {
  const ul = $("log");
  ul.innerHTML = "";
  if (!lines.length) {
    ul.innerHTML = '<li class="muted">Nothing yet.</li>';
    return;
  }
  for (const l of lines.slice(0, 12)) {
    const li = document.createElement("li");
    li.className = l.level;
    const t = document.createElement("time");
    t.textContent = new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    li.append(t, document.createTextNode(l.text));
    ul.append(li);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.job) {
    const before = changes.job.oldValue;
    renderJob(changes.job.newValue ?? null);
    if (before?.status === "running" && changes.job.newValue?.status !== "running") loadCollected();
  }
  if (changes.logLines) renderLog(changes.logLines.newValue);
});

// ── boot ────────────────────────────────────────────────────────────
(async () => {
  await loadSettings();
  $("cap").textContent = settings.dailyPageCap;
  const { job, logLines } = await chrome.storage.local.get(["job", "logLines"]);
  renderJob(job ?? null);
  renderLog(logLines ?? []);
  if (settings.apiKey) await testConnection();
  showSettings(!connected);
  if (!connected) fillAddressSelect();
  await refreshTarget();
  ticker = setInterval(renderJobMessage, 1000);
})();
