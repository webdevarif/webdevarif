# Roadmap over MCP

Per workspace: tracks, releases, chapters with tasks, knowledge notes and a schedule-change log (`packages/database/src/schema/roadmap.ts`, migration 0046). Page: `/dashboard/workspaces/<slug>/roadmap` with tabs Now and next, Timeline, Chapters, Releases, Knowledge. Service: `apps/web/lib/crm/roadmap.ts`; tools: `apps/web/lib/mcp/roadmap.ts`.

Scopes: `roadmap:read`, `roadmap:write` (CRM keys do not get them automatically). Every tool needs `workspace` and is limited to the key's user and that workspace. Every write logs activity.

- Read: `roadmap_overview`, `roadmap_tracks_list`, `release_list`, `release_get`, `chapter_list` (`withTasks`), `chapter_get`, `note_search`, `schedule_changes_list`.
- Write: `roadmap_track_upsert` (`defaults` adds the 7 tracks), `release_create` (idempotent by version), `release_update_status` (planned, beta, production, rolled_back; history kept), `release_import_changelog` (dry run by default; parses `## vYYYY.MM.DD (sha) - title` plus Cards / Merchants see / Migrations lines; never changes an existing version; a version listed twice keeps the newest), `chapter_create` (idempotent by code or title), `chapter_update` (date and status changes go to the schedule log; moving a passed date needs `reason`), `chapter_reorder`, `chapter_insert_before` (dry run by default; shifts later planned chapters by the overlap), `chapter_drop` (reason required; never deleted), `task_add`, `task_bulk_add` (dry run by default), `task_update` (dropped needs `dropReason`; the first started task makes a planned chapter active), `note_add` (same title on the same place returns the existing note).

Seed script used for GoFitment: `scripts/seed-gofitment-roadmap.py <base> <key>` (idempotent).
