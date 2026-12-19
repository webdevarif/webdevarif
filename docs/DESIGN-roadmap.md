# Roadmap inside a workspace: design note (for Arif's approval, no code yet)

## Reuse
- Workspace menu (Overview, Calendar, Outreach, Analytics) gets **Roadmap**.
- Writes go through `lib/crm/service.ts` (activity log), MCP tools in a new `lib/mcp/roadmap.ts`, scopes like `CRM_TOOL_SCOPES`.
- Drag: `components/crm/board-dnd.tsx`. Side panel: the item drawer pattern. Toasts: sonner.
- Tasks can link to an existing board item (`work_items.id`), so checklists are not duplicated.

## Schema (one additive migration, 0046; nothing existing changes)
All tables have `user_id` + `workspace_id` (FK, every query filtered by both). No cascade deletes: rows are never hard-deleted, they get `status = dropped` + `drop_reason`.

| Table | Main columns |
|---|---|
| `roadmap_tracks` | name, color, icon, position, archived |
| `roadmap_releases` | track_id, version, sha, released_on, env (`planned/beta/production/rolled_back`), env_history jsonb `[{env, at}]`, merchant_line, changes jsonb `[{type: feature/fix/security/infra/docs, text}]`, links jsonb, migrations, rollback_to, source (`manual/changelog/mcp`), unique(workspace, version) |
| `roadmap_chapters` | track_id (null = cross-track), code (e.g. C1), title, goal, why, status (`planned/active/blocked/done/dropped`), planned_start/end, actual_start/end (all nullable), owner, size, decision_level (L1/L2/L3), owner_approved, depends_on uuid[], knowledge text, position, drop_reason, unique(workspace, code) |
| `roadmap_tasks` | chapter_id, title, status (`pending/in_progress/blocked/done/dropped`), assignee, done_on, work_item_id (optional), result_note, position |
| `roadmap_notes` | attach_type (track/chapter/release) + attach_id, title, body (markdown), tags text[], source_url; full-text index |
| `roadmap_schedule_changes` | chapter_id, field, old_value, new_value, reason, by (manual/mcp/hermes), created_at. Written automatically whenever a chapter date changes |

Idempotency: chapter by (workspace, code or title), release by (workspace, version), task by (chapter, title), so repeats update instead of duplicating.

## Pages (`/dashboard/workspaces/[slug]/roadmap`)
1. **Now and next** strip: active chapters with "N of M tasks", next 2 chapters, last 3 releases with beta/production chip, anything blocked.
2. **Timeline**: CSS grid, week/month columns, zoom month/quarter, today line, one lane per track, chapter bars coloured by status (done dimmed, blocked marked, dropped struck through), release diamonds, click opens side panel (tasks, notes, releases). Drag to move/resize asks for a one-line reason (required when moving a past date). Mobile 390 px: vertical list by week.
3. **Releases** tab: changelog list, filter by track/env, copy merchant line, "Import CHANGELOG.md" (paste text, preview, then import; skips existing versions).
4. **Chapters** tab: table with filters and inline tasks.
5. **Knowledge** tab: search notes.

## MCP tools (scopes `roadmap:read`, `roadmap:write`; existing keys untouched)
Read: `roadmap_overview`, `roadmap_tracks_list`, `release_list`, `release_get`, `chapter_list`, `chapter_get`, `note_search`, `schedule_changes_list`.
Write: `roadmap_track_upsert`, `release_create`, `release_update_status`, `release_import_changelog` (dry_run default true), `chapter_create`, `chapter_update`, `chapter_reorder`, `chapter_insert_before` (dry_run default true, returns proposed shifts), `chapter_drop` (reason required), `task_add`, `task_update`, `task_bulk_add` (dry_run default true), `note_add`.
Every write: workspace slug required, returns the object plus its CRM URL, logs activity, errors come back as tool errors.

## Build order (each part tested on staging, then your "go")
1. Schema + MCP tools + Now and next + Releases with CHANGELOG import.
2. Chapters, tasks, knowledge tab, schedule-change log.
3. Timeline with drag and the mobile layout.
4. Seed GoFitment on staging; live only after your "go".

## Seed data: what I checked
- `CHANGELOG.md` in the local GoFitment checkout: the newest heading is `v2026.12.08`; **`v2026.12.13` is not there yet** (local checkout is behind). Commit `390826a2` exists (#671, changelog). I will `git fetch` before importing.
- Rollback `b1f9ca3c`: the commit exists in the repo. Whether it is the live rollback image is not verified; it will be marked "unverified".
- Chapters C1 to C9 with size and L3 flags: present in `BETA-CHAPTERS-STANDARD-REQUIREMENTS-2026-12.md` (section 4 table). No dates are given, so they go in as `planned` with no dates.
- PRs #667, #668, #672, #673: not checked yet; checked with `gh` at seed time.

## Open questions
1. Tracks: are the 7 defaults right (Shopify app, Admin dashboard, API and MCP, Website, Docs, Marketing, Infrastructure)?
2. Roadmap only for `gofitment` first, or for every workspace?
3. Which chapter is active right now (C1?)
