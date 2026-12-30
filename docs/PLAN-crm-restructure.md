# webdevarif → Personal CRM: restructure plan

Status: Stage 0 done, Stage 1 started on branch `crm-v2` (tag `pre-crm` = untouched baseline).
Written 2026-12-18 from a read of the repo (`~/Projects/webdevarif`) and a read-only look at the live database.

## 0. What exists today (facts)

- Next.js 16 + Drizzle + Postgres. One app (`apps/web`), 3 packages (`database`, `shared`, `ui`), one desktop-app plan (`focus-app/`).
- ~60 dashboard pages, 49 API route files, 58 DB tables, 40 migrations.
- Live DB is small: 18 MB, 1 user. Tables with real data:

| Table | Rows | What it is |
|---|---|---|
| track_events / track_sessions / track_replays | 3094 / 373 / 339 | own analytics tracker + session replays |
| link_clicks / short_links | 451 / 7 | link shortener |
| shopify_app_events / shopify_shops / shopify_app_intelligence_reports / shopify_partner_apps | 358 / 78 / 48 / 2 | Shopify app funnel + reports |
| feed_items / feed_sources | 64 / 4 | Smart Feed |
| english_tutor_messages / sessions | 23 / 5 | English tutor |
| places_cache | 11 | Google Maps cache |
| social_posts, videos, clients, resumes, focus_sessions, tracked_projects, project_intelligence_reports, api_keys | 1–3 each | barely used |
| 30 other tables | 0 | never used (pillars, topics, prospects, invoices, tasks, outreach_tracker, website_audits, ...) |

- The invoicing / client-tracker module is already built and is the best-finished part: clients, tasks (fixed price), invoices, payments, PDF route, public tokenized invoice link, and a 13-tool MCP endpoint (`/api/mcp`, API-key + scopes). It is empty in live, so it was never used in production.
- 18 REST endpoints under `/api/v1/*` already carry request fields + response examples in `lib/api/catalog.ts`. That metadata is what the new docs accordion can be generated from.
- Fonts now: Syne (all UI text) + DM Mono. Syne is a display face, not a reading face.
- Heavy things: `playwright` (Chromium) used for screenshots, resume PDF, website info; `rrweb` replays; `three`/`react-globe.gl`; one 622-line cron route.

## 1. Target shape

```
Public website  (stays as is for now; redesign later)
Dashboard = personal CRM
  Home          goals, today, drift alerts, focus meter
  Workspaces    Surfacly, GoFitment, TablePilot, Outreach, YouTube, ...
  Calendar      posts/videos/tasks scheduled, publish status
  Finance       expenses (from Gmail), income, monthly cost breakdown
  Invoices      client projects + PDF invoices (main feature, NOT per workspace)
  Integrations  Google (GA4, Search Console, Gmail, Sheets, YouTube), Facebook, LinkedIn, Pinterest
  Docs          one accordion per tool: what it does, input, output
MCP server      the only way to use the scrapers/validators/audits (no forms in the UI)
```

Principle: **one registry, three outputs**. Each tool is defined once (name, zod input, output type, example, scope). From that one definition we generate: the MCP tool, the REST endpoint, and the docs accordion. No hand-written duplicates.

## 2. Stages

### Stage 0 — Safety (before any code)
- `pg_dump` the live DB to a local file; keep the last 3.
- Stop developing against live data: restore the dump into the local Postgres and point dev at that. Live stays read-only reference. (Right now local dev writes straight to live.)
- Git: work on a branch, nothing pushed to `main` without review.
- Decision needed: dev on a **copy** (recommended) or on **live**.

### Stage 1 — Backend triage (no UI change)
1. Freeze: tag the current commit `pre-crm`.
2. Sort every feature into 3 buckets (proposal in section 3).
3. Move the "toolbox" code from `apps/web/lib/{audit,maps,ai,...}` and `api/v1/*` into a new package `packages/toolbox` with no React/Next imports. It only exports typed functions. This keeps the hard-won code safe and lets the app, MCP and scripts share it.
4. Delete nothing yet: unused pages leave the sidebar, code stays in git history/tag. Tables with 0 rows get dropped only in a later, reviewed migration.
5. Fix migration `0016` (FK to non-unique column) so a fresh DB migrates cleanly.

### Stage 2 — MCP server v2 + Docs
1. Extend the existing `/api/mcp` (stateless Streamable HTTP, API-key auth, per-tool scopes). Today it only exposes the 13 client/invoice tools.
2. Add tool groups: `leads` (maps search, place details, email finder/validator, store hunter), `web` (cms, speed, mobile, domain), `seo` (ai, geo, semantic, entity), `strategy` (competitor, persona, funnel), `social` (profile analyzer, post generator), later `crm` (workspaces, goals, tasks, activity, calendar, expenses).
3. Docs page in the sidebar: one collapsible accordion per tool with description, how it works, input table, output example, rate/cost notes, required keys. Generated from the registry, so docs cannot drift from code.
4. Remove the tool forms from the UI (only the docs remain).
5. Long jobs (maps scrape, audits) return a job id and are polled, so the web server never holds a request open.

### Stage 3 — CRM core (data model)
New tables (small, boring, indexed):
- `workspaces` (name, color, status, weekly_focus_target %)
- `goals` (workspace, title, target value, deadline) and `key_results` (metric, current, source)
- `tasks` reuse + `planned_for` date; `activity_log` (who/what/when/source: manual, hermes, focus-app, cron)
- `calendar_items` (workspace, type: post|video|task, channel, scheduled_at, status, asset links, publish result)
- `metric_snapshots` (workspace, source, metric, value, date) — daily GA/GSC/YouTube numbers.
Home screen answers: where am I vs goal, which workspace was ignored for N days, what is due tomorrow. Drift rule: daily job flags a workspace with no activity for N days or below its weekly focus share.

### Stage 4 — Invoices as a main feature
- Move Clients + Invoices out of any workspace into top-level sidebar.
- A "client project" = client + fixed-price tasks; invoice built from ticked tasks (already works).
- PDF: generate invoice PDF (exists via `/api/invoices/[id]/pdf`). Add: upload an existing PDF invoice (received or issued elsewhere), store in R2, attach to client/project, mark paid/unpaid.
- Replace the Chromium-based PDF with a light renderer so one invoice does not start a browser (RAM).

### Stage 5 — Integrations (read first, write later)
Order, cheapest and safest first:
1. **Hermes → CRM via MCP**: Hermes pushes activity, tasks, expenses, outreach rows. No new OAuth, no new server load.
2. **One Google OAuth connection** (read-only scopes): GA4, Search Console, Sheets, later Gmail. Daily snapshot into `metric_snapshots`; nothing live-queried on page load.
3. **Expenses from Gmail**: easiest is Hermes (already has Gmail) parsing receipts and pushing `expense` rows over MCP. Built-in Gmail sync only if you want it to run with Hermes off.
4. **Social scheduling** via official APIs only (Facebook Page, LinkedIn, Pinterest, Instagram business). Never browser automation, so your main accounts stay safe.
5. **YouTube**: official API upload + scheduled publish, or manual upload with metadata pushed into the workspace.

### Stage 6 — Scheduler (lightweight and verifiable)
- One tick endpoint, called every minute by a Dokploy schedule. It picks due `calendar_items` with `SELECT ... FOR UPDATE SKIP LOCKED`, publishes, writes result, retries with backoff.
- Idempotency key per item so a double tick never double-posts.
- Heartbeat row + a "last tick" indicator on Home; alert if no tick for 5 min. This is how you know the schedule actually works.
- No always-on worker, no queue server, no GPU. Everything is small HTTP calls.

### Stage 7 — Frontend (later, as you said)
- New CRM layout inspired by your references (left nav, pipeline cards, side detail panel, bulk bar).
- Font change (below). Public site redesign after.

## 3. Backend inventory: keep / move to MCP / retire

**Keep in the CRM (core)**: clients, invoices, tasks, projects/tracked_projects + tracker (your own analytics), link shortener, videos, social posts/studio, outreach tracker, focus sessions + focus-app, API keys, auth.

**Move to the toolbox + MCP (documented, no UI form)**:
| Tool | Source | Needs |
|---|---|---|
| Google Maps place search / place details / reviews | `lib/maps`, `/api/v1/gm/*` | Google Maps key |
| Email finder, email validator | `lib/audit/email-*` | none (DNS/SMTP checks) |
| Shopify store hunter | `lib/ai/shopify-store-hunter` | OpenRouter |
| CMS/tech detector, website speed, mobile check, domain/RDAP, website analyze | `lib/audit/*` | PageSpeed key optional |
| AI SEO, GEO, semantic SEO, entity SEO | `lib/ai`, `lib/audit` | OpenRouter |
| Competitor finder / analysis, buyer persona, marketing funnel | `lib/ai` | OpenRouter |
| Social profile analyzer, post generator, image generator | `lib/ai`, `lib/social` | OpenRouter / image model |
| Shopify listing optimizer, app intelligence | `lib/ai`, `lib/shopify` | OpenRouter / Partner API |
| Screenshot, website-info | `lib/screenshot`, `lib/maps` | Chromium (heavy) |

**Review with you (low use or unclear)**: English tutor/drills (23 messages, personal), Smart Feed (64 items), resume generator (1), A/B testing page, session replays (339 rows, heaviest storage), `docs/docs.md` (an old auth roadmap from a previous project).

**Likely retire** (0 rows, no UI use): pillars, sub_pillars, topics, prospects/prospect_reports, saved_personas, shared_reports, website_audits, audit_reports, project_personas — only after you confirm.

## 4. Lightweight rules
- No Chromium in the request path: replace invoice/resume PDF with a pure-JS renderer; keep Chromium only for the rare screenshot tool, run on demand (or use an external screenshot API, already half-wired via Microlink).
- All third-party metrics are fetched by a daily job and stored; pages read from our DB.
- Session replays: keep only 14–30 days, sampled.
- Cron: split the 622-line cron into small named jobs with their own status rows.
- Next.js `standalone` already in use; keep one container + Postgres.

## 5. Font
Current: Syne everywhere. Proposal:
- UI text: **Inter** (clear at small sizes in tables/forms, tabular numbers for money).
- Numbers / IDs / code: **Geist Mono** (or JetBrains Mono).
- Bangla: add **Hind Siliguri** as fallback so Bangla text is not rendered in a system font.
- Syne only for big marketing headings, if you like it there.
Changing this is a ~10-line edit in `app/layout.tsx` + CSS variables; reversible.

## 6. Risks to know
- YouTube API: uploads from an unaudited API project are forced to private until Google audits the app; daily quota allows only a handful of uploads. Scheduled publish works, but verify with one test first.
- Facebook/Instagram: use only the GoFitment Page and business accounts through Graph API; no scripted logins on personal accounts.
- LinkedIn and Pinterest posting APIs need app approval; can take days. Start the application early.
- Gmail OAuth in "Testing" mode drops the refresh token after 7 days; personal-use apps must be set to "In production" (unverified warning is fine for one user), or let Hermes do the Gmail reading.
- Live DB port 5432 is open to the internet with a password; move to SSH tunnel when convenient.

## 7. Decisions (Arif, 2026-12-18)
1. Work against a **staging DB** = restored copy of live (Postgres 18, same as live). Schema changes are drizzle migrations proven on staging, then at release: dump live -> migrate live -> deploy. `scripts/staging-refresh.sh` re-copies live into staging (read-only on live, keeps last 5 dumps in `~/Backups/webdevarif-db/`).
2. Invoices are **personal and simple**: e.g. a small job for someone in Bangladesh -> one PDF invoice. BDT (৳) first-class, Bangla+English text, no tax engine. Main sidebar, not inside a workspace. (No uploading of received invoices needed.)
3. **Removed**: English tutor + drills, Smart Feed, Resume generator (done on `crm-v2`; their tables are dropped later in one reviewed migration). Everything else that works as a tool lives on as MCP/API only, with the docs accordion; their UI forms go away.
4. **Font**: Anek Bangla (Bangla + Latin in one family, variable weights) as the main UI face, with a mono for numbers/IDs. Applied when the CRM UI is built, not before.
5. **Design**: inspired by the 5 Dribbble references (Flowen CRM: left nav, pipeline/bar + donut cards, orange accent on calm neutral; property pipeline board with rich cards; Conceptzilla lead table with score bars, side profile panel and bulk-action bar).
6. **Model**: design + code are done by Opus 5.5 only. If only a lower model is available, the work stops instead of continuing on the lower model.

## 8. Stage log
- Stage 0 ✅ live backup, staging DB (local Docker, port 55434), app runs on staging at http://localhost:3000, row counts live == staging (58 tables), `db:migrate` up to date.
- Stage 1 ✅ removed English tutor/drills, Smart Feed (+ its cron section), Resume generator, `/api/tts`, `/api/transcribe`; playwright file-tracing re-pointed from the deleted resume-PDF route to the invoice PDF routes so prod invoice PDFs keep working. Typecheck clean; dashboard pages 200, removed pages 404.
- Stage 1+2 ✅ toolbox + MCP v2 + docs (instead of moving files into `packages/toolbox`, which would have rewritten hundreds of imports for no gain, the tools got ONE registry that wraps the existing, untouched lib code):
  - `apps/web/lib/toolbox/` — `types.ts` (ToolDef), `registry.ts` (25 tools in 8 groups), `calc.ts` (funnel + A/B maths ported out of the old pages), `run.ts` (one validate+run path for MCP and REST), `spec.ts` (docs + markdown generated from the zod schemas).
  - MCP `/api/mcp` = 13 client/invoice tools + 25 toolbox tools + `toolbox_docs` (39). Any scoped key can connect; every tool re-checks its own scope. Big base64 blobs are stripped from MCP output and it is capped at 60k chars.
  - REST: `POST /api/v1/tools/<name>`, `GET /api/v1/tools` (`?format=md`), `GET /api/v1/tools/<name>`. The 17 old `/api/v1/*` paths are now 1-line wrappers on the same tools, so existing callers keep working. New scopes: `shopify:read`, `social:read`, `media:write`.
  - Docs page `/dashboard/api` ("Tools & MCP"): one `<details>` accordion per tool — how it works, input table from the schema, output fields, MCP args + output example + curl, and whether its API key is set on this server. Download .md for handing to another assistant.
  - Removed the tool form pages (lead tools, all web/SEO tools, strategy tools, image studio, social profile optimizer, listing optimizer page; its results component moved into the Shopify app page that still uses it). Old URLs redirect to the docs. GM Prospecting is parked: hidden from the sidebar, pages kept because the public `/r/<token>` report links import them; Outreach workspace absorbs it in Stage 3.
  - Fixed a hydration error on the API-keys panel (dates rendered in the server's UTC vs the browser's +06).
  - Verified on staging: typecheck clean, no new eslint errors (27 pre-existing ones untouched), REST calls (funnel, A/B, sample size, email validator, validation error, missing key), MCP initialize + tools/list (39) + tools/call (website_domain, toolbox_docs), docs page renders with no console errors.

- Stage 3a ✅ CRM core + new design (staging only, not on live):
  - DB: `packages/database/src/schema/crm.ts` → `workspaces`, `goals`, `work_items`, `activity_log` (append-only diary; drift is computed from it). Migration `0040_crm_core.sql`: drizzle-kit had also emitted CREATEs for the 0038/0039 tables (those migrations were hand-written without snapshots); removed, and the 0040 snapshot now matches the real schema (`drizzle-kit generate` → "No schema changes"). Proven on a fresh restore of the latest live dump: 40→41 migrations, 58→62 tables, no errors.
  - Logic: `lib/crm/service.ts` is the only write path (dashboard forms and MCP alike), every write lands in the activity log. `lib/crm/insights.ts` → per-workspace health: on-track / drifting (share of this week < half its focus target) / neglected (untouched ≥ 4 days) / new, with a one-line reason. All day maths in Asia/Dhaka (`lib/crm/dates.ts`).
  - MCP: 12 CRM tools (`crm_overview`, `list_workspaces`, `create_workspace`, `update_workspace`, `list_items`, `add_item`, `update_item`, `log_activity`, `recent_activity`, `list_goals`, `set_goal`, `update_goal`), scopes `crm:read` / `crm:write`; documented on /dashboard/api. MCP now 51 tools.
  - Design: old dark mono look removed from the dashboard. `app/(app)/crm.css` = light warm canvas, white cards, one orange accent (#FF5B14), hatched bar charts + donut (plain SVG/HTML, no chart lib), Anek Bangla for Bangla + Latin. Scoped with `html:has(.crm)`, so the public site keeps Syne/dark. Component classes sit in `@layer components` so Tailwind utilities still override them. Older pages (clients, invoices, analytics, Shopify, docs) inherit the new tokens.
  - Pages: Home (today/overdue/next 7 days, weekly activity, focus split vs target, workspace health table, goals, quick add, "log what I did", recent activity), Workspaces grid, Workspace board (To do / In progress / Done, goals with inline update, activity, settings), Calendar (month grid, workspace filter, day panel, schedule form). New sidebar (Overview / Workspaces / Business / Growth / System) and topbar with mobile drawer.
  - Verified: typecheck clean, eslint clean on new files, production build OK, headless E2E on staging (create workspace → add item → Done → log note → add + update goal → validation message), no console errors, no horizontal overflow at 390px, drawer works.
  - Not done yet (Stage 3b+): social auto-posting to Pages, Gmail expenses, GA/GSC per workspace, Outreach workspace absorbing GM prospecting, Bangla UI labels.

- Stage 3b ✅ workspaces own their channels, analytics and outreach; design pass (staging only):
  - DB `0041_crm_channels.sql`: `workspaces.type`, `workspace_connections` (one row per connected account; token encrypted with the Shopify crypto key, decrypted only in `lib/crm/connections.ts`), post fields on `work_items` (`connection_id`, `publish_status`, `payload`, `external_url`, `publish_error`), `outreach_tracker.workspace_id`.
  - Workspace types (`lib/crm/workspace-types.ts`): general, Shopify app, website, social brand, YouTube, outreach. The type only sets suggested connections and tabs.
  - Connections (`lib/crm/channels.ts` defines each network's connect + post fields): Facebook/Instagram via a Meta token → pick a Page from the list Meta returns; LinkedIn/Pinterest/YouTube by token (checked against the network before saving); X/TikTok by handle (reminders only); Website (tracker project) and Shopify app (Partner app) from our own data. Header shows each as a logo button "Facebook · Connected"; clicking it tests or disconnects.
  - Calendar (one `MonthGrid` used by /dashboard/calendar and each workspace's calendar): past days are read-only; today and later open a menu → post on a connected account (form fields per network, hashtags, preview, time) or add a task. Each day shows a network logo with a count, a green tick count for posted and an orange "N left". The side panel is a short day summary with Post now / I posted it / Cancel.
  - Publishing: API networks go out from the 5-minute health cron (`publishDuePosts`), also `/api/cron/publish`. Manual networks stay reminders.
  - Analytics tab per workspace: website (visitors 7d with delta, sessions, bounce, avg visit, top pages/referrers) and Shopify app (active stores, MRR, installs/uninstalls 30d chart), read from the existing tracker/Partner tables. "Full report" opens the old full pages nested in the workspace.
  - Outreach: one board (`components/crm/outreach/outreach-view.tsx`) used at /dashboard/outreach (All / Personal) and in each workspace tab.
  - Sidebar: Site analytics and Shopify apps removed (they live in workspaces); Outreach under Overview; Videos stays.
  - Design: radius scale chip 5 / control 7 / card 10 / well 12; 3D buttons (gradient, lit top edge, darker bottom edge, lift on hover, press on click) with wider side padding; raised cards; one page container everywhere (1320px, also `PageContainer`); old `@kit/ui` buttons/inputs/cards/stat cards restyled from crm.css only; `//` and "— " kicker labels removed; new logo (orange key, rising "w") as `app/icon.svg`, `favicon.ico`, `apple-icon.png`, `public/logo.svg`; all icons Hugeicons free set.
  - Verified on staging: typecheck clean, no new eslint errors, E2E 19/19 (connect website + Shopify app, fake LinkedIn token rejected by LinkedIn, X by handle, header shows Connected buttons, past days not clickable, day menu → composer → reminder saved → X badge + "1 left" → "I posted it" → green tick, workspace prospect add + move, scope All vs Personal, analytics cards + both full reports 200), no console errors, 390px OK. Real Meta/LinkedIn/YouTube posting is not testable on staging (no real tokens).

- Stage 3c ✅ workspace switcher, workspace icons on R2, one control height (staging only):
  - Sidebar: a switcher under the logo ("All workspaces" or one workspace, with icons; "Add workspace" opens the create dialog). Inside a workspace the top of the sidebar becomes its own menu (Overview, Calendar, Outreach, Analytics when it has data or the type expects it, Settings); the in-page tabs are gone. Business / Content show only in the main (All workspaces) view; inside a workspace the sidebar shows that workspace alone (Overview, Calendar, Outreach, Analytics). Settings moved to an account card at the sidebar foot (initials, name, email; menu: the workspace's settings when inside one, Tools & MCP, API keys, Profile, Sign out); the top bar keeps only breadcrumbs and the date. Next's dev badge is off (`devIndicators: false`) because it covered the card. Works in the mobile drawer.
  - Workspace icon: `workspaces.icon_key` (migration `0042_crm_workspace_icon.sql`, proven on a live-dump copy 40→43). Upload/replace/remove in workspace Settings (drag-drop or file). `POST/DELETE/GET /api/workspaces/<id>/icon`: PNG/JPG/WebP/GIF/AVIF ≤ 2 MB, magic bytes checked (SVG refused), stored in the private R2 bucket, served only to the signed-in owner with `nosniff` and `?v=<key>` cache busting; old object deleted on replace.
  - R2: the live app's `R2_*` values copied from Dokploy into `.env.staging.local` (gitignored, 600) and loaded by the staging compose. It is the live bucket, so staging sets `R2_KEY_PREFIX=staging/` (`lib/storage/r2.ts` prepends it to every key; live has no prefix, behaviour unchanged).
  - Controls: one height token for buttons, inputs and selects (`--crm-h` 38px, `--crm-h-sm` 32px), selects restyled to match inputs, old `@kit/ui` buttons/inputs forced to the same heights. Measured on 15 pages: every control is 38 or 32px, and no row mixes the two.
  - Verified: typecheck clean, no new eslint errors, E2E 16/16 (switcher, workspace menu, fake image refused, real logo uploaded to R2 and served 200 image/png, signed-out request refused, add workspace from the switcher lands in it, back to All), mobile drawer switch works, no overflow at 390px.

- Stage 3d ✅ websites live in workspaces (staging only):
  - Connect → Website now adds a site right there (name, domain, built with) → creates the site with visitor analytics + uptime checks, connects it, shows the tracker snippet with Copy. "Use one I already track" links an existing site. No more "add it on the main tracker first".
  - The old `/dashboard/projects` section moved into the workspace: the site report is `/dashboard/workspaces/<slug>/analytics/site/<id>` (all tabs; back link to the workspace's Analytics); a site opened under the wrong workspace forwards to its own. Setup tab restyled, with a type-to-confirm "Remove this website" (also disconnects it everywhere). The site list page is gone.
  - Old links: `/dashboard/projects` → `/dashboard/workspaces`; `/dashboard/projects/<id>` forwards to its workspace (keeps `?tab=`), or asks which workspace to move it into; `/tools/tracker*` updated. API keys moved to `/dashboard/api-keys` (old URL redirects).
  - Shopify apps still come from `/dashboard/shopify` (Partner API credentials); not moved yet.
  - Verified: typecheck, no new lint errors, E2E 14/14 (add site, bad domain refused, snippet + copy, card in Analytics, header button, setup tab, back link, old link forward, wrong-workspace forward, remove) + orphan site → pick workspace → moved; no console errors.

- Stage 3e: YouTube channel workspaces get live analytics (free Data API v3, an API key):
  - Connect -> YouTube now takes the channel's @handle, link or id (no UC id hunt) plus a free API key (stored encrypted). Uploads stay reminders.
  - Top of the workspace Overview: channel strip (subscribers, total views, videos, avg views per video, week gain). A youtube-type workspace without a channel shows a Connect card there.
  - Analytics tab: 7/28-day subscriber and view gains, two growth lines, and the latest 50 videos with views, likes, comments, Short labels and a bar.
  - Growth is built from one snapshot per day (`youtube_snapshots`, migration 0043); `/api/cron/youtube` (CRON_SECRET) keeps it filling when nobody opens the dashboard.
  - Not available with an API key alone: watch hours, impressions, traffic sources (need the channel owner's OAuth, YouTube Analytics API). Subscriber counts are rounded by YouTube above 1,000.
  - Staging uses a local stand-in server (`YOUTUBE_API_BASE`, scratch/mock_youtube.py); the real API is untested until a key is added.

- Stage 3f: "Continue with Pinterest" (OAuth) replaces pasting a token:
  - Connect -> Pinterest -> Continue with Pinterest -> Pinterest's own page (Allow) -> back in the workspace the dialog opens by itself and asks which board to pin to. Each workspace can sign in as a different Pinterest account. Token paste stays as a fallback.
  - Tokens: access 30 days, refresh 60 days; the app refreshes a day before expiry (verified by forcing expiry). Stored AES-GCM encrypted, never sent to the browser; between Allow and the board choice they wait in an encrypted httpOnly cookie.
  - Env: PINTEREST_APP_ID, PINTEREST_APP_SECRET, PINTEREST_ENV (sandbox while the app has Trial access; production once Standard is approved). Pinterest app 1658044, redirect links https://webdevarif.com/api/connect/pinterest/callback and http://localhost:3000/...
  - Trial = Sandbox: boards and pins are visible only to their creator, so nothing posts publicly yet. Switching PINTEREST_ENV to production after Standard access needs each workspace to reconnect (sandbox tokens do not work in production).
  - Redirects are built from the browser's address (x-forwarded-*), never `req.url`, which shows the server's 0.0.0.0:3000 behind the proxy.
  - Verified on staging in the owner's Chrome with the real Pinterest consent: connect, board list (empty sandbox gets a "WebDevArif CRM" board), scheduled pin posted, token refresh.

## 9. Old open decisions (answered above)
1. Dev against a copy of live (recommended) or live itself?
2. "Invoice checker + PDF": confirm both (a) invoices you issue to clients as PDF, and (b) uploading received/other PDF invoices to track.
3. Approve the keep / MCP / retire lists in section 3.
4. Approve the font proposal, and whether to apply it now or with the redesign.

## Stage: Production tab and one video status (2026-12-30)
- `lib/crm/production.ts` (pure, tested in `tests/production.test.ts`): one stage per video (queued, making, review, waiting, publishing, scheduled, live, failed), phase chips, plain status line, Mon-Sun Dhaka week count (YT+FB of one video count once). Items uploaded on a platform (video id, or the agent note "Scheduled in YouTube Studio / Meta Business Suite") count as scheduled.
- New workspace tab Production (`/dashboard/workspaces/<slug>/production`, youtube type): this week, Waiting for you (film, reviewer verdicts, Approve), AI is making (one line per video, steps in a read-only side sheet), Scheduled by week, Queue (6 + fold), Went out in 7 days.
- Analytics keeps only results, with a one-line Production strip on top (old production cards and upload schedule panel removed).
- Board cards and calendar chips show Scheduled / Live for videos (no strike-through for a scheduled video). Home has a Content machine table, one row per channel.
- Posting plan per channel (`channel_profiles.cadence`, migration 0055; `lib/crm/cadence.ts`): reels and long videos a week and their Dhaka times, default 3 + 1 at 22:30 / 22:00. Edit plan dialog and MCP `channel_plan_set cadence` set it. Publish slot rules (`youtube_next_slot`, publish, reschedule) use it. Production and Home show week (Mon-Sun) and month done/target with a tick when complete; month target = weekly x days / 7. Past = the channel's own video list (Studio uploads count), future = CRM schedule.
