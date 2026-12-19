# Item checklists over MCP

An item can carry a step checklist (`work_item_steps`). Creating it with a template (`add_item template=youtube_video`) adds the template's 49 steps; `apply_template` adds only the missing ones and refreshes owner and due day, never touching progress.

Tools (all in `lib/mcp/crm.ts`, scopes in `CRM_TOOL_SCOPES`):

- `tick_step` / `tick_steps`: one or many steps of one item, one transaction (all or nothing). Each step takes `state` done|todo|na (or `done: boolean`), `note`, `evidenceUrl`, `by` (hermes|argus|arif|auto|manual, default mcp). n/a needs a note and counts as finished. The first finished step moves a to-do item to "doing"; when every step is done or n/a the item is done.
- `get_item` (`compact: true` = a progress line per phase plus the open steps), `list_open_steps` (filter `workspace`, `owner`, `dueBefore`), `add_step`, `list_templates`, `apply_template`.
- `update_item` accepts `appendNote` (dated line), `scheduledAt` / `publishedAt` as ISO with offset (e.g. `2026-12-20T22:00:00+06:00`; wins over scheduledDay+scheduledTime), `publishStatus`, `externalId`. `add_item` accepts `scheduledAt`.
- `delete_item`: hard delete, only for status dropped, needs `confirm: true`, cascades to steps.
- `crm_overview` has a "Videos in production" block.

Template registry (`lib/crm/item-templates.ts`): each step has `owner` (hermes|argus|arif) and optional `dueOffsetDays` from the item's scheduled day (Dhaka). Due days are stored on the step and move when the item is rescheduled. Open steps with a due day show as ghost entries on the calendar and in the day panel (overdue ones on today).

Auto "went public": `checkWentPublic()` (`lib/crm/auto-public.ts`) runs from the 5-minute `/api/cron/health` tick and from `/api/cron/video-public`. It only looks at YouTube videos that are past their time, not yet published, and have a video id or link: about 1 quota unit each. Public sets publishStatus=published, publishedAt, ticks H4 (by auto); the item stays "doing" until its steps are done.

Regression test: `pnpm exec tsx` with `NODE_OPTIONS="--import ./tests/stub-server-only.mjs" --test tests/mcp-tools-list.test.ts` (a Date schema makes `tools/list` fail).
