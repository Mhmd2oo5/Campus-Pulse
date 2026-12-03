-- DEMO DATA for Member 2's features (reports, votes, freshness, dashboard).
-- Run AFTER schema.sql and Member 1's seed (needs at least 4 users and one
-- active resource per category). Safe to run repeatedly: it removes its own
-- earlier rows first (they are tagged "[demo]" in the comment).
--
--   mysql -u USER -p campus_pulse < backend/sql/demo_reports.sql
--
-- Re-run it right before recording the demo so the ages are fresh (5 minutes
-- ago really means 5 minutes before you run it).

USE campus_pulse;

DELETE FROM reports WHERE comment LIKE '%[demo]';

SET @u1 = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 0);
SET @u2 = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 1);
SET @u3 = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 2);
SET @u4 = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 3);

SET @study1 = (SELECT id FROM resources WHERE category = 'Study area'   AND is_active ORDER BY id LIMIT 1 OFFSET 0);
SET @study2 = (SELECT id FROM resources WHERE category = 'Study area'   AND is_active ORDER BY id LIMIT 1 OFFSET 1);
SET @lab1   = (SELECT id FROM resources WHERE category = 'Computer lab' AND is_active ORDER BY id LIMIT 1 OFFSET 0);
SET @lab2   = (SELECT id FROM resources WHERE category = 'Computer lab' AND is_active ORDER BY id LIMIT 1 OFFSET 1);
SET @print1 = (SELECT id FROM resources WHERE category = 'Printer'      AND is_active ORDER BY id LIMIT 1 OFFSET 0);
SET @print2 = (SELECT id FROM resources WHERE category = 'Printer'      AND is_active ORDER BY id LIMIT 1 OFFSET 1);
SET @cafe1  = (SELECT id FROM resources WHERE category = 'Cafeteria'    AND is_active ORDER BY id LIMIT 1 OFFSET 0);

INSERT INTO reports (resource_id, user_id, reported_condition, comment, created_at) VALUES
  -- Freshness example: a 5 min old "Quiet" outweighs an 80 min old "Crowded"; the 121 min old one is expired.
  (@study1, @u1, 'Quiet',               'Plenty of desks free upstairs [demo]',  CURRENT_TIMESTAMP - INTERVAL 5 MINUTE),
  (@study1, @u2, 'Crowded',             'Group project crowd [demo]',            CURRENT_TIMESTAMP - INTERVAL 80 MINUTE),
  (@study1, @u3, 'Moderate',            'Was busy this morning [demo]',          CURRENT_TIMESTAMP - INTERVAL 121 MINUTE),
  (@study2, @u2, 'Crowded',             'Hard to find a seat [demo]',            CURRENT_TIMESTAMP - INTERVAL 15 MINUTE),
  (@lab1,   @u3, 'Many computers free', 'Most machines open [demo]',             CURRENT_TIMESTAMP - INTERVAL 12 MINUTE),
  (@lab2,   @u4, 'Full',                'Waiting for a seat [demo]',             CURRENT_TIMESTAMP - INTERVAL 8 MINUTE),
  (@print1, @u1, 'Working',             'Paper and toner available [demo]',      CURRENT_TIMESTAMP - INTERVAL 6 MINUTE),
  (@print2, @u4, 'Out of order',        'Paper jam, needs staff [demo]',         CURRENT_TIMESTAMP - INTERVAL 25 MINUTE),
  (@cafe1,  @u2, 'Long wait',           'Line out the door [demo]',              CURRENT_TIMESTAMP - INTERVAL 4 MINUTE),
  (@cafe1,  @u3, 'Moderate wait',       'Line is moving steadily [demo]',        CURRENT_TIMESTAMP - INTERVAL 40 MINUTE);

-- Community validation: a few confirmations/disputes by other students.
INSERT INTO votes (report_id, user_id, vote_type)
SELECT r.id, v.user_id, v.vote_type
FROM (
  SELECT 'Quiet' AS cond, @study1 AS res, @u2 AS user_id, 'confirm' AS vote_type UNION ALL
  SELECT 'Quiet',         @study1,        @u3,            'confirm'              UNION ALL
  SELECT 'Quiet',         @study1,        @u4,            'dispute'              UNION ALL
  SELECT 'Working',       @print1,        @u2,            'confirm'
) v
JOIN reports r ON r.resource_id = v.res AND r.reported_condition = v.cond AND r.comment LIKE '%[demo]'
WHERE r.user_id <> v.user_id
ON DUPLICATE KEY UPDATE vote_type = VALUES(vote_type);
