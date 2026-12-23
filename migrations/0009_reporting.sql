CREATE VIEW mb_answers AS
SELECT a.user_id,a.game_date,a.question_order,a.question_id,a.is_correct,a.timed_out,a.points,
       m.platform,m.version,m.visit,m.source,a.answered_at,a.rowid AS seq
FROM user_answers a LEFT JOIN mb_events m
 ON m.id='daily:'||a.game_date||':'||a.user_id||':'||a.question_order
WHERE coalesce(m.test,0)=0 AND a.user_id NOT IN (SELECT user_id FROM mb_excluded);
CREATE VIEW mb_scores AS
WITH streaks AS (
 SELECT *,sum(1-is_correct) OVER (PARTITION BY user_id,game_date ORDER BY answered_at,seq) AS run
 FROM mb_answers
), totals AS (
 SELECT user_id,game_date,run,count(*) n,sum(is_correct) hits,sum(points) pts
 FROM streaks GROUP BY user_id,game_date,run
)
SELECT user_id,game_date,sum(n) answered_count,sum(hits) correct_count,sum(pts) score,max(hits) best_streak
FROM totals GROUP BY user_id,game_date;
CREATE VIEW mb_people AS SELECT * FROM users u WHERE id NOT IN (SELECT user_id FROM mb_excluded)
AND NOT EXISTS (SELECT 1 FROM mb_events e WHERE e.player=u.id AND e.test=1 AND e.event='sign_up');
