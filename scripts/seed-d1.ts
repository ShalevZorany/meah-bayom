import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assembleDailyGame } from '../shared/gameLogic';
import { getIsraelDateString, shiftDateString } from '../shared/israelTime';
import type { BuiltQuestion } from './build-question-bank';

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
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
  const tmpDir = path.resolve(process.cwd(), 'data');
  const chunkSize = 250;

  console.log(`Seeding ${questions.length} questions into D1 (${flag}) in chunks of ${chunkSize}...`);

  for (let start = 0; start < questions.length; start += chunkSize) {
    const chunk = questions.slice(start, start + chunkSize);
    const sqlLines = chunk.map(
      (q) =>
        `INSERT OR REPLACE INTO questions (id, category_id, difficulty, prompt, options_json, correct_index, explanation, source_name, source_url, visual_type, visual_payload, verification_status, verified_by, verified_at, content_hash, active) VALUES (${sqlStr(q.id)}, ${sqlStr(q.categoryId)}, ${sqlStr(q.difficulty)}, ${sqlStr(q.prompt)}, ${sqlStr(JSON.stringify(q.options))}, ${q.correctIndex}, ${sqlStr(q.explanation)}, ${sqlStr(q.sourceName)}, ${sqlStr(q.sourceUrl)}, ${sqlStr(q.visualType)}, ${sqlStr(q.visualPayload)}, ${sqlStr(q.verificationStatus)}, ${q.verificationStatus === 'verified' ? "'canonical-dataset'" : 'NULL'}, ${q.verificationStatus === 'verified' ? "datetime('now')" : 'NULL'}, ${sqlStr(q.contentHash)}, 1);`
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

  // Pre-schedule 30 consecutive days starting today (Israel time) with zero repeats
  const today = getIsraelDateString(new Date());
  const pool = questions.map((q) => ({
    id: q.id,
    categoryId: q.categoryId,
    difficulty: q.difficulty,
  }));
  const used = new Set<string>();
  const gameLines: string[] = [];

  for (let d = 0; d < 30; d++) {
    const gameDate = shiftDateString(today, d);
    const chosen = assembleDailyGame(pool, `meah-bayom:${gameDate}`, used);
    for (const q of chosen) used.add(q.id);
    const idsJson = JSON.stringify(chosen.map((q) => q.id));
    gameLines.push(
      `INSERT OR IGNORE INTO daily_games (game_date, question_ids_json, status) VALUES (${sqlStr(gameDate)}, ${sqlStr(idsJson)}, 'published');`
    );
  }

  const gamesFile = path.join(tmpDir, 'seed-daily-games.sql');
  fs.writeFileSync(gamesFile, gameLines.join('\n'), 'utf8');
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, `--file=${gamesFile}`], {
      stdio: 'pipe',
      env: { ...process.env, CI: 'true' },
    });
    console.log(`Pre-scheduled 30 daily games starting ${today} (${flag}).`);
  } finally {
    fs.unlinkSync(gamesFile);
  }
}

main();
