-- Owner, 2026-12-30: no manual tasks in the CRM; only approvals stay with Arif. Run after a live backup.
BEGIN;
-- 1. Automated routines and manual-only tasks leave the list (dropped, with the reason).
UPDATE work_items SET status = 'dropped', updated_at = now(),
  notes = coalesce(notes || E'\n', '') || 'Removed 2026-12-30 (owner: no manual tasks; automatic jobs are not tasks). ' ||
    CASE WHEN title LIKE 'Routine: Quora%' THEN 'Quora needs a person and is no longer part of the line.'
         WHEN title LIKE 'Routine:%' THEN 'This runs as an automatic job; its results show in Activity.'
         WHEN title LIKE 'Voice queue:%' THEN 'This runs as an automatic job.'
         ELSE 'No API can do this, so it is not part of the line.' END
WHERE status IN ('todo','doing') AND (
  title LIKE 'Routine:%' AND title NOT LIKE 'Routine: Tasbih voice batch%'
  OR title LIKE 'Voice queue: daily 14:30%'
  OR title LIKE 'YT · EP01 · Set Related video on all 5 Shorts%'
  OR title LIKE 'FB · Add second admin + 2FA on the Page%');
-- 2. Tasbih voices are all made: that routine is finished.
UPDATE work_items SET status = 'done', updated_at = now(), notes = coalesce(notes || E'\n', '') || 'Done 2026-12-30: all 59 voices made; the job is paused.'
WHERE status IN ('todo','doing') AND title LIKE 'Routine: Tasbih voice batch%';
-- 3. Open YouTube video checklists: manual-only owner steps go, API steps lose the owner.
UPDATE work_item_steps s SET na = true, note = 'Removed 2026-12-30: no API can do this (owner: no manual steps).'
FROM work_items i WHERE i.id = s.item_id AND i.template = 'youtube_video' AND i.status IN ('todo','doing') AND NOT s.done AND NOT s.na AND s.step_key IN ('G10','H5');
UPDATE work_item_steps s SET owner = 'hermes', label = CASE s.step_key
    WHEN 'G2' THEN 'Uploaded by API (private until its publish time)'
    WHEN 'D4' THEN 'YouTube policy: AI label and not-for-kids set by the publish API, no advice, human-input log updated' END
FROM work_items i WHERE i.id = s.item_id AND i.template = 'youtube_video' AND i.status IN ('todo','doing') AND NOT s.done AND s.step_key IN ('G2','D4');
UPDATE work_item_steps s SET label = CASE s.step_key
    WHEN 'G3' THEN 'Title read back by API' WHEN 'G4' THEN 'Description read back by API' WHEN 'G5' THEN 'Tags read back by API'
    WHEN 'G6' THEN 'Thumbnail set and read back by API' WHEN 'G7' THEN 'Captions (SRT) uploaded by API'
    WHEN 'G8' THEN 'Audience, AI label, category, language read back by API' WHEN 'G9' THEN 'Added to the right playlist by API'
    WHEN 'H2' THEN 'Scheduled by API (publish time set)' END
FROM work_items i WHERE i.id = s.item_id AND i.template = 'youtube_video' AND i.status IN ('todo','doing') AND NOT s.done AND s.step_key IN ('G3','G4','G5','G6','G7','G8','G9','H2');
SELECT 'open items overdue now' AS what, count(*) FROM work_items WHERE status IN ('todo','doing') AND coalesce(scheduled_at, due_date::timestamptz) < now()
UNION ALL SELECT 'open owner steps (approvals)', count(*) FROM work_item_steps s JOIN work_items i ON i.id = s.item_id WHERE i.status IN ('todo','doing') AND s.owner = 'arif' AND NOT s.done AND NOT s.na;
COMMIT;
