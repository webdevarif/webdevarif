-- Owner, 2026-12-30 (second pass): manual-only reminders leave the list; reviews are closed by the weekly server job.
BEGIN;
UPDATE work_items SET status = 'dropped', updated_at = now(),
  notes = coalesce(notes || E'\n', '') || 'Removed 2026-12-30 (owner: no manual tasks; only approvals stay). ' ||
    CASE WHEN title LIKE 'YT · YPP · Rule change%' THEN 'The weekly review job reads YouTube Partner rules when they matter.'
         WHEN title LIKE 'YT · vidIQ · Credits reset%' THEN 'A reminder only; agents check vidIQ credits when they need them.'
         WHEN title LIKE 'YT · Playlists · Create next 3%' THEN 'Playlists are set by the publish step (API) when needed.'
         ELSE 'It needs a person and is no longer part of the automatic line.' END
WHERE status IN ('todo','doing') AND (
     title LIKE 'Waiting: LinkedIn Company Page posting is manual%'
  OR title LIKE 'Waiting: Instagram is OFF%'
  OR title LIKE 'Shopify Community: answer fitment questions%'
  OR title LIKE 'YT · YPP · Rule change%'
  OR title LIKE 'YT · vidIQ · Credits reset%'
  OR title LIKE 'YT · Playlists · Create next 3%')
RETURNING left(title, 60);
COMMIT;
