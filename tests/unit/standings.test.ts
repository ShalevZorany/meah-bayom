import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { initializeStandings, recordScore, standings } from '../../worker/standings';

it('imports only ranked points once and adds daily totals without match history', () => {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(statement: string, ...values: (string | number)[]) {
      const rows = db.prepare(statement).all(...values);
      return { toArray: () => rows };
    },
  } as unknown as SqlStorage;
  try {
    db.exec(`
      CREATE TABLE ranks(id TEXT, name TEXT, rating INTEGER);
      CREATE TABLE history(id TEXT, day TEXT, score INTEGER, outcome INTEGER, ranked INTEGER);
      INSERT INTO ranks VALUES ('a','A',1020), ('b','B',980);
      INSERT INTO history VALUES ('a','2026-11-30',30,1,1), ('b','2026-11-30',0,-1,1),
        ('a','2026-12-01',400,1,0), ('a','2026-12-01',20,0,1), ('a','2026-12-01',15,1,1);
    `);
    initializeStandings(sql);
    const player = { id: 'a', name: 'New name', score: 33 };
    recordScore(sql, '2026-12-24', player, false);
    recordScore(sql, '2026-12-24', { ...player, score: 0 }, false);
    recordScore(sql, '2026-12-24', { id: 'b', name: 'B', score: 33 }, true);
    initializeStandings(sql);
    expect(standings(sql, null)[0]).toEqual({ name: player.name, games: 5, wins: 2, rating: 98 });
    expect(standings(sql, '2026-12-01')[0]).toEqual({ name: player.name, games: 4, wins: 1, rating: 68 });
    expect(standings(sql, '2026-12-24')).toEqual([
      { name: 'B', games: 1, wins: 1, rating: 33 },
      { name: player.name, games: 2, wins: 0, rating: 33 },
    ]);
    expect(db.prepare('SELECT count(*) AS n FROM history').get()?.n).toBe(5);
    expect(db.prepare('SELECT count(*) AS n FROM ranked_daily').get()?.n).toBe(5);
  } finally {
    db.close();
  }
});
