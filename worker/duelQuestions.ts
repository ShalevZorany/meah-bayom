import { eligibleQuestionRow } from '../shared/questionQuality';

export const DUEL_QUESTION_COUNT = 10;
export const DUEL_FETCH_BATCH = 60;
export const MAX_RECENT_QUESTIONS_PER_PLAYER = 250;
export const RECENT_QUESTIONS_TTL_MS = 60 * 24 * 60 * 60 * 1000;

export interface DuelQuestionRow {
  id: string;
  prompt: string;
  options_json: string;
  prompt_en: string | null;
  options_en_json: string | null;
  correct_index: number;
}

export interface DuelHistorySql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Array<Record<string, unknown>> };
}

export function initDuelHistoryTable(sql: DuelHistorySql): void {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS player_recent_questions(player_id TEXT PRIMARY KEY, ids_json TEXT NOT NULL, updated_at INTEGER NOT NULL)',
  );
}

function parseIdList(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function loadRecentQuestionIds(
  sql: DuelHistorySql,
  playerIds: string[],
  now = Date.now(),
): Set<string> {
  const cutoff = now - RECENT_QUESTIONS_TTL_MS;
  const recent = new Set<string>();
  const uniquePlayers = Array.from(new Set(playerIds.filter(Boolean)));
  for (const pid of uniquePlayers) {
    const row = sql
      .exec('SELECT ids_json, updated_at FROM player_recent_questions WHERE player_id = ?', pid)
      .toArray()[0];
    if (!row) continue;
    if (Number(row.updated_at ?? 0) < cutoff) continue;
    for (const qid of parseIdList(row.ids_json)) {
      recent.add(qid);
    }
  }
  return recent;
}

export function recordRecentQuestionIds(
  sql: DuelHistorySql,
  playerIds: string[],
  questionIds: string[],
  now = Date.now(),
): void {
  const validIds = questionIds.filter(Boolean);
  if (validIds.length === 0) return;

  const cutoff = now - RECENT_QUESTIONS_TTL_MS;
  const uniquePlayers = Array.from(new Set(playerIds.filter(Boolean)));
  const newSet = new Set(validIds);

  for (const pid of uniquePlayers) {
    const row = sql
      .exec('SELECT ids_json, updated_at FROM player_recent_questions WHERE player_id = ?', pid)
      .toArray()[0];
    const existing =
      row && Number(row.updated_at ?? 0) >= cutoff ? parseIdList(row.ids_json) : [];
    const merged = [...existing.filter((id) => !newSet.has(id)), ...validIds];
    const trimmed =
      merged.length > MAX_RECENT_QUESTIONS_PER_PLAYER
        ? merged.slice(merged.length - MAX_RECENT_QUESTIONS_PER_PLAYER)
        : merged;
    sql.exec(
      'INSERT OR REPLACE INTO player_recent_questions(player_id, ids_json, updated_at) VALUES(?, ?, ?)',
      pid,
      JSON.stringify(trimmed),
      now,
    );
  }

  // Opportunistically prune stale player entries older than 60 days
  sql.exec('DELETE FROM player_recent_questions WHERE updated_at < ?', cutoff);
}

export async function selectDuelQuestions(
  db: D1Database,
  todayIsrael: string,
  needsEnglish: boolean,
  recentIds: Set<string> = new Set(),
): Promise<DuelQuestionRow[]> {
  const enClause = needsEnglish
    ? "AND prompt_en IS NOT NULL AND trim(prompt_en) != '' AND json_array_length(options_en_json) = 4"
    : '';

  const query = `SELECT id, prompt, options_json, prompt_en, options_en_json, correct_index FROM questions
    WHERE active = 1 AND verification_status = 'verified' AND visual_type IS NULL ${enClause}
    AND id NOT IN (SELECT value FROM daily_games, json_each(question_ids_json) WHERE game_date >= ?)
    ORDER BY random() LIMIT ${DUEL_FETCH_BATCH}`;

  const fresh: DuelQuestionRow[] = [];
  const fallback: DuelQuestionRow[] = [];
  const pickedIds = new Set<string>();

  const collectBatch = async () => {
    const { results } = await db.prepare(query).bind(todayIsrael).all<DuelQuestionRow>();
    for (const row of results) {
      if (pickedIds.has(row.id)) continue;
      if (!eligibleQuestionRow(row)) continue;
      pickedIds.add(row.id);
      if (recentIds.has(row.id)) {
        fallback.push(row);
      } else {
        fresh.push(row);
      }
    }
  };

  await collectBatch();
  if (fresh.length < DUEL_QUESTION_COUNT) {
    await collectBatch();
  }

  if (fresh.length >= DUEL_QUESTION_COUNT) {
    return fresh.slice(0, DUEL_QUESTION_COUNT);
  }
  return [...fresh, ...fallback].slice(0, DUEL_QUESTION_COUNT);
}
