-- Live row fix for the two false bounces (2026-12-30). Run ONLY after Arif's OK, after a live backup.
-- 515i: Gmail's notice was a temporary Delay, so the prospect goes back to "sent" (no longer lost/bounced).
-- trickedoutcustoms: the domain has no MX record. It stays lost, but as "no MX", not as a counted bounce.
BEGIN;
UPDATE outreach_tracker
   SET status = 'sent',
       lead_data = (lead_data - 'bounced' - 'ended') || jsonb_build_object('delivery', jsonb_build_object('state', 'delayed', 'at', '2026-12-29T18:17:00Z')),
       updated_at = now()
 WHERE lower(contact_email) = 'customerservice@515i.com' AND lead_data->>'bounced' = 'true';
UPDATE outreach_tracker
   SET lead_data = (lead_data - 'bounced') || jsonb_build_object('ended', 'no_mx', 'noMx', true),
       updated_at = now()
 WHERE lower(contact_email) = 'info@trickedoutcustoms.com' AND lead_data->>'bounced' = 'true';
INSERT INTO outreach_events (id, user_id, outreach_id, kind, direction, subject, body, source, occurred_at, created_at)
SELECT gen_random_uuid(), user_id, id, 'note', 'in',
       CASE WHEN lower(contact_email) = 'customerservice@515i.com' THEN 'Correction: delivery delayed, not bounced' ELSE 'Correction: domain cannot receive mail (no MX record)' END,
       CASE WHEN lower(contact_email) = 'customerservice@515i.com'
            THEN 'Gmail sent a temporary Delay notice on 29 Dec, not a bounce. Back to Sent; a real failure would still stop it.'
            ELSE 'trickedoutcustoms.com has no MX record, so this address cannot receive mail. Kept as Lost; not counted as a bounce for the pause.' END,
       'manual', now(), now()
  FROM outreach_tracker WHERE lower(contact_email) IN ('customerservice@515i.com', 'info@trickedoutcustoms.com');
SELECT contact_email, status, lead_data->>'bounced' AS bounced, lead_data->>'ended' AS ended FROM outreach_tracker
 WHERE lower(contact_email) IN ('customerservice@515i.com', 'info@trickedoutcustoms.com');
COMMIT;
