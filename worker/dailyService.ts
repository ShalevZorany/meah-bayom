import { assembleDailyGame, createSeededRng, seededShuffle, type PoolQuestion } from '../shared/gameLogic';
import { DAILY_QUESTION_COUNT, LEGACY_DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import { shiftDateString } from '../shared/israelTime';
import { eligibleQuestionRow } from '../shared/questionQuality';

type QuestionRow = Parameters<typeof eligibleQuestionRow>[0] & {
  id: string;
  category_id: string;
  difficulty: Difficulty;
};

const QUESTION_POOL = 'SELECT id, category_id, difficulty, prompt, options_json, correct_index, prompt_en, options_en_json FROM questions WHERE active = 1';

/**
 * Ensures a 20-question daily game exists in D1 for the given Israel date (YYYY-MM-DD).
 * All players on that day receive the exact same ordered list of 20 question IDs.
 * Avoids repeating questions used in the previous 29 days whenever the verified pool allows.
 */
export async function ensureDailyGame(db: D1Database, gameDate: string): Promise<string[]> {
  const existing = await db
    .prepare('SELECT question_ids_json FROM daily_games WHERE game_date = ?')
    .bind(gameDate)
    .first<{ question_ids_json: string }>();

  if (existing) {
    const parsed = JSON.parse(existing.question_ids_json) as string[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  }

  // Gather recently used question IDs from the past 29 days to prevent repeats
  const windowStart = shiftDateString(gameDate, -29);
  const recentRows = await db
    .prepare('SELECT question_ids_json FROM daily_games WHERE game_date >= ? AND game_date < ?')
    .bind(windowStart, gameDate)
    .all<{ question_ids_json: string }>();

  const excludeIds = new Set<string>();
  for (const row of recentRows.results) {
    try {
      const ids = JSON.parse(row.question_ids_json) as string[];
      for (const id of ids) excludeIds.add(id);
    } catch {
      // ignore malformed
    }
  }

  const toPool = (rows: QuestionRow[]): PoolQuestion[] => rows.filter(eligibleQuestionRow).map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    difficulty: r.difficulty,
  }));
  const verified = await db.prepare(`${QUESTION_POOL} AND verification_status = 'verified'`).all<QuestionRow>();
  let pool = toPool(verified.results);
  // Fresh databases may need active pending questions to fill a complete game.
  if (pool.length < DAILY_QUESTION_COUNT) {
    const active = await db.prepare(QUESTION_POOL).all<QuestionRow>();
    pool = toPool(active.results);
  }

  if (pool.length === 0) {
    return [];
  }

  // Try assembling excluding recently used questions; if not enough remain, relax exclusions
  let chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, excludeIds);
  if (chosen.length < Math.min(DAILY_QUESTION_COUNT, pool.length)) {
    chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, new Set());
  }

  const ids = chosen.map((q) => q.id);
  const json = JSON.stringify(ids);

  // INSERT OR IGNORE guarantees race-safety if 50 players open the game simultaneously at 00:00:00
  await db
    .prepare(
      "INSERT OR IGNORE INTO daily_games (game_date, question_ids_json, status) VALUES (?, ?, 'published')"
    )
    .bind(gameDate, json)
    .run();

  // Re-read canonical row in case another concurrent request won the insert
  const canonical = await db
    .prepare('SELECT question_ids_json FROM daily_games WHERE game_date = ?')
    .bind(gameDate)
    .first<{ question_ids_json: string }>();

  return canonical ? (JSON.parse(canonical.question_ids_json) as string[]) : ids;
}

/**
 * Ensures a legacy 100-question daily game exists in legacy_daily_games
 * so App Store iOS versions <= 2.1.4 continue working without interruption.
 */
export async function ensureLegacyDailyGame(db: D1Database, gameDate: string): Promise<string[]> {
  const existing = await db
    .prepare('SELECT question_ids_json FROM legacy_daily_games WHERE game_date = ?')
    .bind(gameDate)
    .first<{ question_ids_json: string }>();

  if (existing) {
    const parsed = JSON.parse(existing.question_ids_json) as string[];
    if (Array.isArray(parsed) && parsed.length === LEGACY_DAILY_QUESTION_COUNT) {
      return parsed;
    }
  }

  const windowStart = shiftDateString(gameDate, -29);
  const recentRows = await db
    .prepare('SELECT question_ids_json FROM legacy_daily_games WHERE game_date >= ? AND game_date < ?')
    .bind(windowStart, gameDate)
    .all<{ question_ids_json: string }>();

  const excludeIds = new Set<string>();
  for (const row of recentRows.results) {
    try {
      const ids = JSON.parse(row.question_ids_json) as string[];
      for (const id of ids) excludeIds.add(id);
    } catch {
      // ignore malformed
    }
  }

  const toPool = (rows: QuestionRow[]): PoolQuestion[] => rows.filter(eligibleQuestionRow).map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    difficulty: r.difficulty,
  }));
  const verified = await db.prepare(`${QUESTION_POOL} AND verification_status = 'verified'`).all<QuestionRow>();
  let pool = toPool(verified.results);
  if (pool.length < LEGACY_DAILY_QUESTION_COUNT) {
    const active = await db.prepare(QUESTION_POOL).all<QuestionRow>();
    pool = toPool(active.results);
  }
  if (pool.length === 0) return [];

  const available = pool.filter((q) => !excludeIds.has(q.id));
  const source = available.length >= LEGACY_DAILY_QUESTION_COUNT ? available : pool;
  const rng = createSeededRng(`meah-bayom-legacy:${gameDate}`);
  const ids = seededShuffle(source, rng).slice(0, LEGACY_DAILY_QUESTION_COUNT).map((q) => q.id);

  await db
    .prepare(
      "INSERT OR IGNORE INTO legacy_daily_games (game_date, question_ids_json, status) VALUES (?, ?, 'published')"
    )
    .bind(gameDate, JSON.stringify(ids))
    .run();

  const canonical = await db
    .prepare('SELECT question_ids_json FROM legacy_daily_games WHERE game_date = ?')
    .bind(gameDate)
    .first<{ question_ids_json: string }>();

  return canonical ? (JSON.parse(canonical.question_ids_json) as string[]) : ids;
}
