# Plan: Blog line in the CRM (workspace `gofitment`)

Ordered by Arif on 31 December 2026 through the GoFitment SEO session. Written on Opus 5.6, so this is a plan only: CRM code
and design are Opus 5.5 work, in-session, never delegated. Nothing here is built. Start at step 1.

The CRM is the cockpit (plan, topics, progress, results, on/off). Writing, keyword research and publishing stay on the Mac.
Do not build them here.

## Facts checked on 31 December 2026
- Newest migration is `0056_video_vertical`; this one is `0057`. Repo `crm-v2` is level with `origin/main` (`930619e`, live).
- Tabs: `lib/crm/workspace-types.ts` (`WorkspaceTab`, `tabs`) and `components/dashboard/sidebar.tsx` line 89.
- Tools: a `registerXTools` file plus an `X_TOOL_SCOPES` map spread into `CRM_TOOL_SCOPES` (`lib/mcp/crm.ts` 520-548).
  `tests/mcp-tools-list.test.ts` fails when a tool has no scope or a schema holds a Date.
- `adminTool` (`lib/leads/gofitment-admin.ts`) already reads `campaign_links_list` (96 links, fields as in the order).
  `campaign_link_analytics` returns `{link, clicksByDate: [{date, total, human}], clicks: [...]}`.
- No link has `campaign: "blog_cta"` yet, and `https://gofitment.com/blog/feed.json` answers 404 on live and beta.
- `loadGsc` (`lib/crm/google-data.ts`) reads only the top 6 pages of the whole site and assumes a lag of 2 days. The Blog
  page needs its own query.

## Decisions where the order was open or did not fit together
1. **A topic Arif adds in one line** has no keyword and no kind yet. The order calls it "kind `owner`", but `owner` is a
   `source`. So: `source: "owner"`, `kind: null`, `keyword: null`, `why: "Added by you"`. The worker fills them with
   `blog_topic_upsert`. Readers must accept null for `kind`, `keyword`, `volume` and `difficulty`.
2. **Upsert never undoes Arif.** `blog_topic_upsert` changes facts only (title, keyword, volume, difficulty, kind, why,
   evidenceUrl, priority). It never changes status or his order, and never brings back a skipped topic. A new topic starts
   as `idea`. A field left out keeps its old value.
3. **Order**: `ownerPosition` first (nulls last), then `priority` (higher first), then `createdAt`. MCP cannot set
   `ownerPosition`; only the page can.
4. **Status follows the stage**: first `running` stage -> `writing`; `review: done` -> `ready`; `live: done` -> `live`. A failed
   stage leaves the status alone and shows red with its note. `skipped` is not changed by a stage update: the tool answers
   "skipped by the owner, stop" as an error, so a running worker stops.
5. **Approval belongs to one PR.** Arif's click stores `approvedAt` and the `prNumber`. A later `blog_post_update` with another
   `prNumber` clears it. `approved` is returned by `blog_topic_list` per topic; `blog_plan_get` returns `approvedSlugs: []`.
   No MCP tool can set it (same rule as P3 on videos).
6. **perWeek and weekdays must agree**: `blog_plan_set` refuses a plan where `perWeek` differs from the number of weekdays.
   `mix` is a cycle (2 + 1 + 1 = 4 posts), not a weekly count. `weekdays` are `mon`..`sun`.
7. **Two sources for results.** The page reads Google and clicks itself. A `blog_result_log` row is used only when the CRM's own
   read failed, with its day shown. "In Google's index" comes only from the worker; no row = "not read".
8. **Numbers**: `value | empty | absent | failed`. Volume missing = "not read yet". Failed read = "could not read", with the
   last good value and its day. Never 0 for either.
9. `enabled: false` is what the worker must obey: it reads the plan again right before it publishes.

## Step 1: schema (`packages/database/src/schema/blog.ts`, migration `0057_blog_line`)
Additive only. Every table has `workspaceId` (FK, cascade) and `userId` (FK, cascade).

| Table | Columns | Key |
|---|---|---|
| `blog_plans` | enabled (false), weekdays jsonb, time varchar(5), timezone varchar(40), perWeek int, mode varchar(8), mix jsonb, startsOn date, updatedAt | PK workspaceId |
| `blog_topics` | id, slug varchar(120), title, keyword?, volume?, difficulty?, kind?, why?, source, evidenceUrl?, priority int?, ownerPosition int?, status, note?, url?, prNumber?, approvedAt?, approvedPr?, liveAt?, createdAt, updatedAt | unique (workspaceId, slug) |
| `blog_stages` | topicId (FK), stage, state, note?, startedAt?, finishedAt?, updatedAt | unique (topicId, stage) |
| `blog_results` | topicId (FK), day date, impressions?, clicks?, position real?, indexed bool?, ctaClicks jsonb?, state?, loggedAt | unique (topicId, day) |

Queries in `packages/database/src/queries/blog.ts`; every query filters by `userId` and `workspaceId`.

## Step 2: pure rules (`lib/crm/blog-rules.ts`) and service (`lib/crm/blog.ts`)
Pure and tested without a database: `nextSlots(plan, now, n)`, `monthProgress`, `sortTopics`, `statusAfter(stage, state, status)`,
`mergeUpsert(old, input)`, `approvalAfter(topic, prNumber)`, `nextKind(mix, liveTopics)`.

Tests in `tests/blog-rules.test.ts`: `startsOn` in the future; a slot earlier today; month edge in Dhaka time; upsert keeps his
order and a skipped topic; left-out field against explicit null; new PR clears approval; stage update on a skipped topic refused.

## Step 3: tools (`lib/mcp/blog.ts`, `BLOG_TOOL_SCOPES`)
Names and fields exactly as in the order: `blog_plan_get`, `blog_plan_set`, `blog_topic_upsert`, `blog_topic_list`,
`blog_topic_set`, `blog_post_update`, `blog_result_log`. The two readers need `crm:read`, the rest `crm:write`. Answers are JSON
text. Dates are plain strings in the schema.

Prove on staging with real keys: no scope refused, read-only key refused on each write, another user's workspace "No workspace",
the same upsert twice = one row, the same result day twice = one row, missing number comes back as null.

## Step 4: own reads (`lib/crm/blog-data.ts`)
- **Feed**: `https://gofitment.com/blog/feed.json`; on 404 fall back to `sitemap.xml`, URLs `/blog/<slug>/` (title from the topic
  row, else the slug; the rest absent). The page says which source it used.
- **Clicks**: one `campaign_links_list`, matched by the codes in the feed's `links`, field `humanClicks`. Per-day numbers need one
  call per link, so load them only when a row is opened.
- **Google**: dimensions `page` + `date`, `dimensionFilterGroups` page contains `/blog/`, last 20 days. Last covered day = the
  newest date with a row. 7 days up to that day against the 7 before. Position weighted by impressions. An article Google
  returned no row for is `empty` ("not shown yet"), not failed.
- Each read fails alone and is cached for 15 minutes.

## Step 5: page (`workspaces/[slug]/blog/page.tsx`)
New tab `blog` after `production` for `shopify_app`, `saas` and `website`. A workspace without a plan shows one line and "Set up the
plan". Follow Production: `PageShell`, 1320 px, Hugeicons core free, no violet, `AutoRefresh` while a stage runs.
Load `impeccable` and `design-taste-frontend` first.

1. Top strip: next post (title, day, time), on/off, "1 a week, Tuesday 10:00" with Edit plan, this month done / planned.
2. Waiting for you (only in `approve` mode): Approve or send back with a comment.
3. Topics: up / down, skip, add one line. Title, keyword, searches a month, difficulty, kind, the reason in one sentence.
4. In progress: one row per article with its stage; the running one animated like the video line.
5. Live: article, day, shown / clicks / position (7 days and before), index state, install clicks per place, last day covered.
6. Calendar: planned and published posts with a blog mark. These are `blog_topics`, not `work_items`: pass them to `MonthGrid` as
   a separate list, so the post publisher can never pick them up.

## Step 6: seed
Plan: enabled, `["tue"]`, `10:00`, `Asia/Dhaka`, perWeek 1, `auto`, mix 2/1/1, startsOn `2027-01-05` (a Tuesday).
Topics, status `next`, in this order, volume and difficulty absent:

| slug | kind | keyword |
|---|---|---|
| `free-vin-parts-lookup` | howto | parts lookup by vin |
| `vcdb-pcdb-qdb` | howto | vcdb |
| `universal-fit-vs-vehicle-specific` | comparison | universal fitment |
| `auto-parts-inventory-management` | howto | auto parts inventory management |

They get `ownerPosition` null and `priority` 40, 30, 20, 10, so Arif's own moves still win.

## Added by Arif, 31 December 2026, 12:10 (built on staging the same day, Opus 5.5; corrected against the code)
His words, summarised: show each blog post with a progress bar like the videos; a click opens a dialog with the post, what was
made for it, which keywords it focuses on (highlighted) and its SEO state; a featured image, or several pictures, made with our
image model. "Automatic, no approval needed, I only want to see it."

At launch: the worker shows the line today as 4 `work_items` (kind `post`, channel `blog`, titles "Blog: ...", 5/12/19/26 Jan,
ids in the worker's `crm-blog-items.json`). Drop those at the live release, together with the SEO session, and tell it to stop
`blog_crm.py sync`, so nothing shows twice.

As built (differences from the first draft of this section are marked "corrected"):
1. **Progress bar.** One bar per article from `blog_stages`, the 7 steps Topic, Research, Writing, Fact check, Page, Review, Live
   (corrected: "Writing" is the tool's stage `draft`; "Ready" is the status after `review: done`, not a step; `indexed` and
   `result14` come after Live and show in the dialog, not on the bar). Running step pulses orange, failed step red with its note.
   Line under it: "Ready since Thu 31 Dec, goes live Tue 5 Jan 10:00", "Research failed: <note>", or for a planned article
   "Writing starts <the last Wednesday at least 5 days before>, goes live ...". Slots go to ready first, then writing, then the
   topic list (`blog-rules.ts` `writingStarts`, `blog-data.ts`).
2. **Dialog on click** (`components/crm/blog/article-dialog.tsx`), from the Blog tab and from the Calendar tab (corrected: the
   calendar cell shows a "Blog" mark; the day's "Blog on this day" card links to `/blog?a=<slug>`, which opens the dialog).
   Left: the article, main keyword orange, others blue. Right: how Google may show it, keyword table (in post, a month,
   difficulty; null = "not read"), SEO checks pass/fail, pictures, links to our pages, questions, steps with notes. Markdown is
   turned into React text (headings, lists, quotes, bold, code, links to http(s) or site paths only); a `<script>` in it shows as
   text. No Approve button in `auto`; in `approve` a "Waiting for you" section has one. Phone: one column, facts first.
3. **`blog_post_content`** as written; table `blog_contents` (topicId PK/FK). Last write wins.
4. **`blog_image_generate`** `{workspace, slug, scene, role}` and **`blog_image_list`** `{workspace, slug}` (one-hour links to
   `/api/crm/blog-image?id=..&exp=..&sig=..`, own HMAC label, so a film link never opens a picture). Corrected: model
   `black-forest-labs/flux.2-pro` on OpenRouter's `/api/v1/images`, `aspect_ratio 16:9`, JPEG; it returns 1824x1024 at $0.045
   (OpenRouter's `usage.cost`), not 1792x1024. The old `image_generate` path asks for `openai/dall-e-3`, which OpenRouter no
   longer lists. Limits in the tool, checked before any money is spent: 4 per article, 20 per workspace month (Dhaka month).
   Style added by the server. The worker must look at each picture: the first test cover had the letters "VIN" on a plate.
5. Tests: `tests/blog-rules.test.ts` (18, pure). On staging over HTTP with real keys: 44 checks (scopes, read-only key,
   other user, upsert twice, null numbers, stages, skipped, results, content, script as text). Limits with a fake model:
   fifth picture refused, 21st in a month refused, last month not counted.

## Step 7: proof, then live on Arif's word
Staging only: tsc, full suite, tool checks, screenshots at 1440 and 390 (empty, running, failed stage, failed Google read), console
clean. Then ask Arif. Live order: live backup, migration proven on a restore of that dump, migration on live, `scripts/release.sh`,
seed through MCP on live, read back.

## Found on the way, same release if Arif agrees
- `claimDuePosts` ignores `status`: a dropped post that is still `scheduled` goes out. Add `AND status <> 'dropped'` and a test.
- `git stash@{0}`: Channel plan "Rules" on the page (written on Opus 5.6; review or rewrite on 5.5).
