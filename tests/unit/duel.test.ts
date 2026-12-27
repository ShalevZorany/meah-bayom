import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { compare, points } from '../../shared/duel';
import {
  DUEL_QUESTION_COUNT,
  MAX_RECENT_QUESTIONS_PER_PLAYER,
  initDuelHistoryTable,
  loadRecentQuestionIds,
  recordRecentQuestionIds,
  selectDuelQuestions,
  type DuelHistorySql,
} from '../../worker/duelQuestions';

function makeInMemoryD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE questions (
      id TEXT PRIMARY KEY,
      prompt TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      prompt_en TEXT,
      options_en_json TEXT,
      visual_type TEXT,
      verification_status TEXT NOT NULL DEFAULT 'verified',
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE daily_games (
      game_date TEXT PRIMARY KEY,
      question_ids_json TEXT NOT NULL
    );
  `);
  const d1 = {
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      let params: SQLInputValue[] = [];
      return {
        bind(...values: SQLInputValue[]) {
          params = values;
          return this;
        },
        async all() {
          return { results: stmt.all(...params) };
        },
      };
    },
  } as unknown as D1Database;
  return { db, d1 };
}

function makeHistorySql(): { db: DatabaseSync; sql: DuelHistorySql } {
  const db = new DatabaseSync(':memory:');
  const sql: DuelHistorySql = {
    exec(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      const isSelect = /^\s*select/i.test(query);
      if (isSelect) {
        return { toArray: () => stmt.all(...(bindings as SQLInputValue[])) as Array<Record<string, unknown>> };
      }
      stmt.run(...(bindings as SQLInputValue[]));
      return { toArray: () => [] };
    },
  };
  initDuelHistoryTable(sql);
  return { db, sql };
}

it('awards 10 plus the seconds on the server clock only for correct answers', () => {
  for (let second = 0; second <= 30; second++) {
    const ms = second * 1000;
    expect(points(ms, true)).toBe(40 - second);
    expect(points(ms, false)).toBe(0);
    if (second < 30) expect(points(ms + 999, true)).toBe(40 - second);
  }
  for (const ms of [-1, 30001, NaN, Infinity]) expect(points(ms, true)).toBe(0);
});

it('breaks ties by accuracy and then total correct response time', () => {
  const a = { name: 'A', avatar: 'owl', score: 80, hits: 3, time: 20000, answered: true };
  expect(compare(a, { ...a, score: 81 })).toBeLessThan(0);
  expect(compare(a, { ...a, hits: 2, time: 100 })).toBeGreaterThan(0);
  expect(compare(a, { ...a, time: 21000 })).toBeGreaterThan(0);
  expect(compare(a, a)).toBe(0);
});

describe('Live Duel question selection and recent repeat filter', () => {
  it('uses the full Hebrew pool for Hebrew-only rooms and requires English when an English player joins', async () => {
    const { db, d1 } = makeInMemoryD1();
    const insertQ = db.prepare(
      'INSERT INTO questions (id, prompt, options_json, correct_index, prompt_en, options_en_json, visual_type, verification_status, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    // 12 Hebrew-only questions + 10 bilingual questions + 1 visual + 1 scheduled for tomorrow
    for (let i = 1; i <= 12; i++) {
      insertQ.run(`he_${i}`, `שאלה בעברית מספר ${i}?`, '["אפשרות א","אפשרות ב","אפשרות ג","אפשרות ד"]', 0, null, null, null, 'verified', 1);
    }
    for (let i = 1; i <= 10; i++) {
      insertQ.run(
        `en_${i}`,
        `שאלה דו לשונית ${i}?`,
        '["אפשרות א","אפשרות ב","אפשרות ג","אפשרות ד"]',
        1,
        `Bilingual question ${i}?`,
        '["Option A","Option B","Option C","Option D"]',
        null,
        'verified',
        1,
      );
    }
    insertQ.run('vis_1', 'שאלת דגל?', '["א","ב","ג","ד"]', 0, 'Flag?', '["A","B","C","D"]', 'flag', 'verified', 1);
    insertQ.run('sched_1', 'שאלה מתוזמנת למחר?', '["א","ב","ג","ד"]', 0, 'Tomorrow?', '["A","B","C","D"]', null, 'verified', 1);
    db.prepare('INSERT INTO daily_games (game_date, question_ids_json) VALUES (?, ?)').run(
      '2026-12-28',
      JSON.stringify(['sched_1']),
    );

    const enMatch = await selectDuelQuestions(d1, '2026-12-27', true);
    expect(enMatch).toHaveLength(DUEL_QUESTION_COUNT);
    expect(enMatch.every((q) => q.id.startsWith('en_'))).toBe(true);
    expect(enMatch.some((q) => q.id === 'sched_1' || q.id === 'vis_1')).toBe(false);

    // Exclude all bilingual IDs to prove Hebrew-only rooms draw directly from Hebrew-only questions
    const excludeEn = new Set(enMatch.map((q) => q.id));
    const heMatch = await selectDuelQuestions(d1, '2026-12-27', false, excludeEn);
    expect(heMatch).toHaveLength(DUEL_QUESTION_COUNT);
    expect(heMatch.every((q) => q.id.startsWith('he_'))).toBe(true);
    expect(heMatch.some((q) => q.id === 'sched_1' || q.id === 'vis_1')).toBe(false);
    db.close();
  });

  it('avoids recently seen questions across back-to-back matches and trims history to 250 per player', async () => {
    const { db, d1 } = makeInMemoryD1();
    const { db: histDb, sql } = makeHistorySql();
    const insertQ = db.prepare(
      'INSERT INTO questions (id, prompt, options_json, correct_index, prompt_en, options_en_json, visual_type, verification_status, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (let i = 1; i <= 20; i++) {
      insertQ.run(`q_${i}`, `שאלת רשת מספר ${i}?`, '["תשובה א","תשובה ב","תשובה ג","תשובה ד"]', 0, null, null, null, 'verified', 1);
    }

    const match1 = await selectDuelQuestions(d1, '2026-12-27', false, loadRecentQuestionIds(sql, ['p1', 'p2']));
    expect(match1).toHaveLength(10);
    recordRecentQuestionIds(sql, ['p1', 'p2'], match1.map((q) => q.id));

    const match2 = await selectDuelQuestions(d1, '2026-12-27', false, loadRecentQuestionIds(sql, ['p1', 'p2']));
    expect(match2).toHaveLength(10);
    const ids1 = new Set(match1.map((q) => q.id));
    expect(match2.every((q) => !ids1.has(q.id))).toBe(true);

    // Third match with only 20 total questions falls back gracefully instead of failing with pool error
    recordRecentQuestionIds(sql, ['p1', 'p2'], match2.map((q) => q.id));
    const match3 = await selectDuelQuestions(d1, '2026-12-27', false, loadRecentQuestionIds(sql, ['p1', 'p2']));
    expect(match3).toHaveLength(10);

    // Ring buffer trims to MAX_RECENT_QUESTIONS_PER_PLAYER
    const bulkIds = Array.from({ length: 300 }, (_, i) => `bulk_${i + 1}`);
    recordRecentQuestionIds(sql, ['p3'], bulkIds);
    const stored = loadRecentQuestionIds(sql, ['p3']);
    expect(stored.size).toBe(MAX_RECENT_QUESTIONS_PER_PLAYER);
    expect(stored.has('bulk_1')).toBe(false);
    expect(stored.has('bulk_300')).toBe(true);

    db.close();
    histDb.close();
  });
});
