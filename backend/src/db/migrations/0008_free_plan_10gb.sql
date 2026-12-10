-- Free plan is now 3 mailboxes with 10 GB each (was 5 users with 5 GB).
-- The seat cap needs no data change: it is min(plan maxUsers, seat_limit) and the plan
-- catalog is re-seeded on boot. Mailbox quotas, however, are stored per mailbox, so raise
-- the quota of every existing mailbox that belongs to a Free workspace. Never lowers a quota.

UPDATE mailboxes AS m
   SET quota_bytes = 10::BIGINT * 1024 * 1024 * 1024
  FROM org_subscriptions AS s
  JOIN subscription_plans AS p ON p.id = s.plan_id
 WHERE s.organization_id = m.organization_id
   AND p.tier = 'free'
   AND m.quota_bytes < 10::BIGINT * 1024 * 1024 * 1024;
