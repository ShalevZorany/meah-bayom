import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assembleDailyGame, type PoolQuestion } from '../shared/gameLogic';
import { getIsraelDateString, shiftDateString } from '../shared/israelTime';
import { DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import type { BuiltQuestion } from './build-question-bank';
import { loadTranslations } from './translations';
import { eligibleQuestionRow, hasEnglishTranslation } from '../shared/questionQuality';

const COOLDOWN_DAYS = 29;
const TARGET_SCHEDULE_DAYS = 30;

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function runD1Sql(flag: string, sql: string): string {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, '--json', '--command', sql], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, CI: 'true' },
  });
}

function runD1SqlOptional(flag: string, sql: string): string | null {
  try {
    return runD1Sql(flag, sql);
  } catch {
    return null;
  }
}

function parseIds(jsonStr: string | null | undefined): string[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function main() {
  const isRemote = process.argv.includes('--remote');
  const replaceFuture = process.argv.includes('--replace-future');
  const flag = isRemote ? '--remote' : '--local';

  const filePath = path.resolve(process.cwd(), 'data/questions.json');
  if (!fs.existsSync(filePath)) {
    console.error('data/questions.json not found. Run npm run questions:build first.');
    process.exit(1);
  }

  const questions = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BuiltQuestion[];
  const translations = loadTranslations();
  console.log(`English translations available: ${Object.keys(translations).length}`);
  const tmpDir = path.resolve(process.cwd(), 'data');
  const chunkSize = 250;

  // Stamp every upserted row with a run-specific UTC timestamp so removed questions
  // are deactivated ONLY after all chunks succeed (zero-downtime for Live Duels & midnight rollover).
  const seedStamp = new Date().toISOString().replace('T', ' ').slice(0, 19);

  console.log(`Upserting ${questions.length} questions into D1 (${flag}) in chunks of ${chunkSize}...`);

  for (let start = 0; start < questions.length; start += chunkSize) {
    const chunk = questions.slice(start, start + chunkSize);
    const sqlLines = chunk.map(
      (q) =>
        `INSERT INTO questions (id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, source_url, visual_type, visual_payload, verification_status, verified_by, verified_at, content_hash, active, prompt_en, options_en_json, explanation_en, source_name_en, updated_at) VALUES (${sqlStr(q.id)}, ${sqlStr(q.categoryId)}, ${sqlStr(q.difficulty)}, ${sqlStr(q.prompt)}, ${sqlStr(JSON.stringify(q.options))}, ${q.correctIndex}, ${sqlStr(q.explanation)}, ${sqlStr(q.sourceName)}, ${sqlStr(q.sourceUrl)}, ${sqlStr(q.visualType)}, ${sqlStr(q.visualPayload)}, ${sqlStr(q.verificationStatus)}, ${q.verificationStatus === 'verified' ? "'canonical-dataset'" : 'NULL'}, ${q.verificationStatus === 'verified' ? "datetime('now')" : 'NULL'}, ${sqlStr(q.contentHash)}, 1, ${sqlStr(translations[q.id]?.promptEn)}, ${sqlStr(translations[q.id] ? JSON.stringify(translations[q.id].optionsEn) : null)}, ${sqlStr(translations[q.id]?.explanationEn)}, ${sqlStr(translations[q.id]?.sourceNameEn)}, ${sqlStr(seedStamp)}) ON CONFLICT(content_hash) DO UPDATE SET category_id=excluded.category_id, difficulty=excluded.difficulty, prompt=excluded.prompt, options_json=excluded.options_json, correct_index=excluded.correct_index, explanation=excluded.explanation, source_name=excluded.source_name, source_url=excluded.source_url, visual_type=excluded.visual_type, visual_payload=excluded.visual_payload, verification_status=excluded.verification_status, active=1, prompt_en=excluded.prompt_en, options_en_json=excluded.options_en_json, explanation_en=excluded.explanation_en, source_name_en=excluded.source_name_en, updated_at=excluded.updated_at;`
    );

    const chunkFile = path.join(tmpDir, `seed-chunk-${start}.sql`);
    fs.writeFileSync(chunkFile, sqlLines.join('\n'), 'utf8');
    try {
      execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, `--file=${chunkFile}`], {
        stdio: 'pipe',
        env: { ...process.env, CI: 'true' },
      });
      console.log(`  Seeded ${Math.min(start + chunkSize, questions.length)}/${questions.length}`);
    } finally {
      fs.unlinkSync(chunkFile);
    }
  }

  console.log(`Deactivating retired questions not in current bank (${flag})...`);
  runD1Sql(
    flag,
    `UPDATE questions SET active = 0 WHERE active = 1 AND (updated_at IS NULL OR updated_at != ${sqlStr(seedStamp)});`
  );

  // Query canonical active verified pool from D1 so IDs match existing rows exactly
  const rawPoolOut = runD1Sql(
    flag,
    "SELECT id, category_id, difficulty, prompt, options_json, correct_index, prompt_en, options_en_json FROM questions WHERE active = 1 AND verification_status = 'verified'"
  );
  const parsedPool = JSON.parse(rawPoolOut) as Array<{
    results: Array<{ id: string; category_id: string; difficulty: Difficulty } & Parameters<typeof eligibleQuestionRow>[0]>;
  }>;
  const eligibleRows = (parsedPool[0]?.results ?? []).filter(eligibleQuestionRow);
  const translatedRows = eligibleRows.filter(hasEnglishTranslation);
  const chosenPoolRows = translatedRows.length >= DAILY_QUESTION_COUNT ? translatedRows : eligibleRows;
  console.log(`Daily assembly pool (${flag}): ${chosenPoolRows.length} questions (translated=${translatedRows.length}, eligible=${eligibleRows.length})`);
  const pool: PoolQuestion[] = chosenPoolRows.map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    difficulty: r.difficulty,
  }));

  const today = getIsraelDateString(new Date());
  const windowStart = shiftDateString(today, -COOLDOWN_DAYS);

  // Load recent & upcoming daily_games plus recent legacy_daily_games (for transition repeat avoidance)
  const rawDailyOut = runD1Sql(
    flag,
    `SELECT game_date, question_ids_json FROM daily_games WHERE game_date >= ${sqlStr(windowStart)} ORDER BY game_date ASC`
  );
  const parsedDaily = JSON.parse(rawDailyOut) as Array<{
    results: Array<{ game_date: string; question_ids_json: string }>;
  }>;

  const gamesByDate = new Map<string, string[]>();
  for (const row of parsedDaily[0]?.results ?? []) {
    const ids = parseIds(row.question_ids_json);
    if (ids.length > 0) gamesByDate.set(row.game_date, ids);
  }

  const legacyByDate = new Map<string, string[]>();
  const rawLegacyOut = runD1SqlOptional(
    flag,
    `SELECT game_date, question_ids_json FROM legacy_daily_games WHERE game_date >= ${sqlStr(windowStart)} AND game_date <= ${sqlStr(today)}`
  );
  if (rawLegacyOut) {
    const parsedLegacy = JSON.parse(rawLegacyOut) as Array<{
      results: Array<{ game_date: string; question_ids_json: string }>;
    }>;
    for (const row of parsedLegacy[0]?.results ?? []) {
      const ids = parseIds(row.question_ids_json);
      if (ids.length > 0) legacyByDate.set(row.game_date, ids);
    }
  }

  // If --replace-future is set, drop cached future dates (> today) from in-memory map before re-assembling
  if (replaceFuture) {
    for (const date of Array.from(gamesByDate.keys())) {
      if (date > today) gamesByDate.delete(date);
    }
  }

  const gameLines: string[] = [];
  for (let d = 0; d < TARGET_SCHEDULE_DAYS; d++) {
    const gameDate = shiftDateString(today, d);
    const existing = gamesByDate.get(gameDate);

    // Always preserve today's already-published game; preserve existing valid future games unless --replace-future
    if (d === 0 && existing && existing.length > 0) {
      continue;
    }
    if (d > 0 && !replaceFuture && existing && existing.length === DAILY_QUESTION_COUNT) {
      continue;
    }

    const wStart = shiftDateString(gameDate, -COOLDOWN_DAYS);
    const wEnd = shiftDateString(gameDate, COOLDOWN_DAYS);
    const excludeWithLegacy = new Set<string>();
    const excludeDailyOnly = new Set<string>();

    for (const [otherDate, ids] of gamesByDate.entries()) {
      if (otherDate !== gameDate && otherDate >= wStart && otherDate <= wEnd) {
        for (const id of ids) {
          excludeDailyOnly.add(id);
          excludeWithLegacy.add(id);
        }
      }
    }
    for (const [legacyDate, ids] of legacyByDate.entries()) {
      if (legacyDate >= wStart && legacyDate <= gameDate) {
        for (const id of ids) excludeWithLegacy.add(id);
      }
    }

    let chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, excludeWithLegacy);
    if (chosen.length !== DAILY_QUESTION_COUNT) {
      chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, excludeDailyOnly);
    }
    if (chosen.length !== DAILY_QUESTION_COUNT) break;

    const ids = chosen.map((q) => q.id);
    gamesByDate.set(gameDate, ids);
    const verb = d === 0 || !replaceFuture ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE';
    gameLines.push(
      `${verb} INTO daily_games (game_date, question_ids_json, status) VALUES (${sqlStr(gameDate)}, ${sqlStr(JSON.stringify(ids))}, 'published');`
    );
  }

  if (gameLines.length > 0) {
    const gamesFile = path.join(tmpDir, 'seed-daily-games.sql');
    fs.writeFileSync(gamesFile, gameLines.join('\n'), 'utf8');
    try {
      execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, `--file=${gamesFile}`], {
        stdio: 'pipe',
        env: { ...process.env, CI: 'true' },
      });
      console.log(
        `Scheduled ${gameLines.length} daily games (${DAILY_QUESTION_COUNT} q/day, replaceFuture=${replaceFuture}) from ${today} (${flag}).`
      );
    } finally {
      fs.unlinkSync(gamesFile);
    }
  } else {
    console.log(`All ${TARGET_SCHEDULE_DAYS} days from ${today} are already scheduled (${flag}).`);
  }
}

main();
