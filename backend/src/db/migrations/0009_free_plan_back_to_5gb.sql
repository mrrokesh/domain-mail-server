-- Free plan storage is 5 GB per mailbox (3 mailboxes). 0008 had raised Free mailboxes to 10 GB.
-- Lower those back to 5 GB, but only where the mailbox is exactly at the 10 GB that 0008 set
-- and uses less than 5 GB, so no stored mail ends up over its quota. Mailboxes using more than
-- 5 GB keep their current quota until their owner frees space or upgrades.

UPDATE mailboxes AS m
   SET quota_bytes = 5::BIGINT * 1024 * 1024 * 1024
  FROM org_subscriptions AS s
  JOIN subscription_plans AS p ON p.id = s.plan_id
 WHERE s.organization_id = m.organization_id
   AND p.tier = 'free'
   AND m.quota_bytes = 10::BIGINT * 1024 * 1024 * 1024
   AND m.used_bytes < 5::BIGINT * 1024 * 1024 * 1024;
