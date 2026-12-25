import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assembleDailyGame, type PoolQuestion } from '../shared/gameLogic';
import { getIsraelDateString, shiftDateString } from '../shared/israelTime';
import { DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import type { BuiltQuestion } from './build-question-bank';
import { loadTranslations } from './translations';
import { eligibleQuestionRow } from '../shared/questionQuality';

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function runD1Sql(flag: string, sql: string): string {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, '--json', '--command', sql], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, CI: 'true' },
  });
}

function main() {
  const isRemote = process.argv.includes('--remote');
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

  console.log(`Marking existing questions inactive before safe upsert (${flag})...`);
  runD1Sql(flag, 'UPDATE questions SET active = 0;');

  console.log(`Upserting ${questions.length} questions into D1 (${flag}) in chunks of ${chunkSize}...`);

  for (let start = 0; start < questions.length; start += chunkSize) {
    const chunk = questions.slice(start, start + chunkSize);
    const sqlLines = chunk.map(
      (q) =>
        `INSERT INTO questions (id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, source_url, visual_type, visual_payload, verification_status, verified_by, verified_at, content_hash, active, prompt_en, options_en_json, explanation_en, source_name_en) VALUES (${sqlStr(q.id)}, ${sqlStr(q.categoryId)}, ${sqlStr(q.difficulty)}, ${sqlStr(q.prompt)}, ${sqlStr(JSON.stringify(q.options))}, ${q.correctIndex}, ${sqlStr(q.explanation)}, ${sqlStr(q.sourceName)}, ${sqlStr(q.sourceUrl)}, ${sqlStr(q.visualType)}, ${sqlStr(q.visualPayload)}, ${sqlStr(q.verificationStatus)}, ${q.verificationStatus === 'verified' ? "'canonical-dataset'" : 'NULL'}, ${q.verificationStatus === 'verified' ? "datetime('now')" : 'NULL'}, ${sqlStr(q.contentHash)}, 1, ${sqlStr(translations[q.id]?.promptEn)}, ${sqlStr(translations[q.id] ? JSON.stringify(translations[q.id].optionsEn) : null)}, ${sqlStr(translations[q.id]?.explanationEn)}, ${sqlStr(translations[q.id]?.sourceNameEn)}) ON CONFLICT(content_hash) DO UPDATE SET category_id=excluded.category_id, difficulty=excluded.difficulty, prompt=excluded.prompt, options_json=excluded.options_json, correct_index=excluded.correct_index, explanation=excluded.explanation, source_name=excluded.source_name, source_url=excluded.source_url, visual_type=excluded.visual_type, visual_payload=excluded.visual_payload, verification_status=excluded.verification_status, active=1, prompt_en=excluded.prompt_en, options_en_json=excluded.options_en_json, explanation_en=excluded.explanation_en, source_name_en=excluded.source_name_en, updated_at=datetime('now');`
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

  // Query canonical active verified pool from D1 so IDs match existing rows exactly
  const rawPoolOut = runD1Sql(
    flag,
    "SELECT id, category_id, difficulty, prompt, options_json, correct_index, prompt_en, options_en_json FROM questions WHERE active = 1 AND verification_status = 'verified'"
  );
  const parsedPool = JSON.parse(rawPoolOut) as Array<{
    results: Array<{ id: string; category_id: string; difficulty: Difficulty } & Parameters<typeof eligibleQuestionRow>[0]>;
  }>;
  const pool: PoolQuestion[] = (parsedPool[0]?.results ?? []).filter(eligibleQuestionRow).map((r) => ({
    id: r.id,
    categoryId: r.category_id,
    difficulty: r.difficulty,
  }));

  const today = getIsraelDateString(new Date());

  // Preserve today's already-published game (if any) so in-progress players are never disrupted,
  // and exclude all questions used in the past 29 days (including today) from tomorrow onwards
  const used = new Set<string>();
  const windowStart = shiftDateString(today, -29);
  const rawRecentOut = runD1Sql(
    flag,
    `SELECT game_date, question_ids_json FROM daily_games WHERE game_date >= ${sqlStr(windowStart)} AND game_date <= ${sqlStr(today)}`
  );
  const parsedRecent = JSON.parse(rawRecentOut) as Array<{
    results: Array<{ game_date: string; question_ids_json: string }>;
  }>;
  let hasTodayGame = false;
  for (const row of parsedRecent[0]?.results ?? []) {
    if (row.game_date === today && row.question_ids_json) {
      hasTodayGame = true;
    }
    try {
      const ids = JSON.parse(row.question_ids_json) as string[];
      for (const id of ids) used.add(id);
    } catch {
      // ignore malformed
    }
  }

  const gameLines: string[] = [];
  for (let d = 0; d < 30; d++) {
    const gameDate = shiftDateString(today, d);
    if (d === 0 && hasTodayGame) {
      continue;
    }
    const chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, used);
    if (chosen.length !== DAILY_QUESTION_COUNT) break;
    for (const q of chosen) used.add(q.id);
    const idsJson = JSON.stringify(chosen.map((q) => q.id));
    const verb = d === 0 ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE';
    gameLines.push(
      `${verb} INTO daily_games (game_date, question_ids_json, status) VALUES (${sqlStr(gameDate)}, ${sqlStr(idsJson)}, 'published');`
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
      console.log(`Scheduled ${gameLines.length} daily games from ${today} (${flag}).`);
    } finally {
      fs.unlinkSync(gamesFile);
    }
  }
}

main();
