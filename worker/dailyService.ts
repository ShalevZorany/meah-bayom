import { assembleDailyGame, createSeededRng, seededShuffle, type PoolQuestion } from '../shared/gameLogic';
import { DAILY_DIFFICULTY_QUOTAS, DAILY_QUESTION_COUNT, LEGACY_DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import { getMsUntilNextIsraelMidnight, getIsraelDateString, shiftDateString } from '../shared/israelTime';
import { eligibleQuestionRow, hasEnglishTranslation } from '../shared/questionQuality';

type QuestionRow = Parameters<typeof eligibleQuestionRow>[0] & {
  id: string;
  category_id: string;
  difficulty: Difficulty;
};

const QUESTION_POOL = 'SELECT id, category_id, difficulty, prompt, options_json, correct_index, prompt_en, options_en_json FROM questions WHERE active = 1';

// A scheduled row can be produced by the unchanged content importer. Only the
// future planner may replace it, and only when its current selection fails.
export async function ensureDailyGame(db: D1Database, gameDate: string, planAhead = false): Promise<string[]> {
  const existing = await db.prepare('SELECT question_ids_json FROM daily_games WHERE game_date = ?')
    .bind(gameDate).first<{question_ids_json:string}>();
  const current: string[] = existing ? JSON.parse(existing.question_ids_json) : [];
  if (current.length && (!planAhead || gameDate <= getIsraelDateString())) return current;

  // Gather recently used question IDs from the past 89 days to prevent repeats
  const windowStart = shiftDateString(gameDate, -89);
  const recentRows = await db
    .prepare('SELECT question_ids_json FROM daily_games WHERE game_date >= ? AND game_date < ?')
    .bind(windowStart, gameDate)
    .all<{ question_ids_json: string }>();

  // Include pre-transition history, without letting ongoing legacy games
  // consume the new game's entire pool.
  const legacy = await db.prepare(`SELECT question_ids_json FROM legacy_daily_games
    WHERE game_date >= ? AND game_date < (SELECT min(game_date) FROM daily_games)`)
    .bind(windowStart).all<{question_ids_json:string}>();
  const excludeIds = new Set<string>();
  for (const row of [...recentRows.results,...legacy.results]) {
    try {
      const ids = JSON.parse(row.question_ids_json) as string[];
      for (const id of ids) excludeIds.add(id);
    } catch {
      // ignore malformed
    }
  }

  if (current.length === 20 && new Set(current).size === 20 && current.every(id => !excludeIds.has(id))) {
    const rows = await db.prepare(`SELECT category_id,difficulty,prompt_en,options_en_json FROM questions
      WHERE active=1 AND verification_status='verified' AND id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(current)).all<QuestionRow>();
    if (rows.results.length === 20 &&
        rows.results.every(hasEnglishTranslation) &&
        rows.results.every(q => rows.results.filter(r => r.category_id === q.category_id).length <= 3) &&
        Object.entries(DAILY_DIFFICULTY_QUOTAS).every(([level, count]) =>
          rows.results.filter(r => r.difficulty === level).length === count)) return current;
  }

  const toPool = (rows: QuestionRow[]): PoolQuestion[] => rows.map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    difficulty: r.difficulty,
  }));
  const verified = await db.prepare(`${QUESTION_POOL} AND verification_status = 'verified'`).all<QuestionRow>();
  const eligibleVerified = verified.results.filter(eligibleQuestionRow);
  const translatedVerified = eligibleVerified.filter(hasEnglishTranslation);
  // Prefer fully translated questions so English mode never falls back to Hebrew;
  // fall back to the full eligible pool only in minimal test DBs without translations.
  let pool = toPool(translatedVerified.length >= DAILY_QUESTION_COUNT ? translatedVerified : eligibleVerified);
  // Fresh databases may need active pending questions to fill a complete game.
  if (pool.length < DAILY_QUESTION_COUNT) {
    const active = await db.prepare(QUESTION_POOL).all<QuestionRow>();
    const eligibleActive = active.results.filter(eligibleQuestionRow);
    const translatedActive = eligibleActive.filter(hasEnglishTranslation);
    pool = toPool(translatedActive.length >= DAILY_QUESTION_COUNT ? translatedActive : eligibleActive);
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

  const now = new Date();
  if (existing && planAhead && ids.length === DAILY_QUESTION_COUNT && gameDate > getIsraelDateString(now)) {
    await db.prepare(`UPDATE daily_games SET question_ids_json=?, updated_at=datetime('now')
      WHERE game_date=? AND question_ids_json=? AND unixepoch() < ?
      AND NOT EXISTS (SELECT 1 FROM daily_turns WHERE game_date=?)
      AND NOT EXISTS (SELECT 1 FROM user_answers WHERE game_date=?)`)
      .bind(json, gameDate, existing.question_ids_json, (now.getTime()+getMsUntilNextIsraelMidnight(now))/1000, gameDate, gameDate).run();
  } else {
    await db.prepare("INSERT OR IGNORE INTO daily_games (game_date, question_ids_json, status) VALUES (?, ?, 'published')")
      .bind(gameDate,json).run();
  }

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
