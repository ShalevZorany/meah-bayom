-- Separate public leaderboard/percentile exclusion from analytics exclusion (mb_excluded).
-- Owners/developers can remain in mb_excluded (analytics only) while still appearing on the public leaderboard.
CREATE TABLE IF NOT EXISTS leaderboard_excluded (
  user_id TEXT PRIMARY KEY
);
