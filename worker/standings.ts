// Run in the Arena transaction. Preserve earned points, never import unranked
// games or the old Elo value. No opponent or match IDs in the new summaries.
export function initializeStandings(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS ranked_daily(
    day TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
    games INTEGER NOT NULL, wins INTEGER NOT NULL, points INTEGER NOT NULL,
    PRIMARY KEY(day,id))`);
  if (sql.exec('SELECT 1 FROM ranked_daily LIMIT 1').toArray().length) return;
  sql.exec(`INSERT INTO ranked_daily(day,id,name,games,wins,points)
    SELECT h.day,h.id,r.name,count(*),sum(h.outcome=1),sum(h.score)
    FROM history h JOIN ranks r ON r.id=h.id
    WHERE h.ranked=1 GROUP BY h.day,h.id`);
}

export function recordScore(sql: SqlStorage, day: string, player: { id: string; name: string; score: number }, won: boolean) {
  sql.exec(
    `INSERT INTO ranked_daily(day,id,name,games,wins,points) VALUES(?,?,?,1,?,?)
     ON CONFLICT(day,id) DO UPDATE SET name=excluded.name, games=games+1,
       wins=wins+excluded.wins, points=points+excluded.points`,
    day, player.id, player.name, Number(won), player.score,
  );
}

// Keep the wire field "rating" for installed clients. All tabs use points.
export function standings(sql: SqlStorage, since: string | null) {
  return sql.exec(
    `WITH totals AS (
       SELECT id,max(day) AS latest,sum(games) AS games,sum(wins) AS wins,sum(points) AS rating
       FROM ranked_daily WHERE day>=? GROUP BY id
     )
     SELECT d.name,t.games,t.wins,t.rating FROM totals t
     JOIN ranked_daily d ON d.id=t.id AND d.day=t.latest
     ORDER BY t.rating DESC,t.wins DESC,d.name,t.id LIMIT 50`,
    since ?? '',
  ).toArray();
}
