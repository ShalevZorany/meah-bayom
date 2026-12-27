import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assembleDailyGame, type PoolQuestion } from '../shared/gameLogic';
import { getIsraelDateString, shiftDateString } from '../shared/israelTime';
import { CATEGORIES, DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import { eligibleQuestionRow } from '../shared/questionQuality';

const DEFAULT_TARGET_DAYS = 30;
const FRESH_DAYS_REPLENISH_THRESHOLD = 45;
const TARGET_BANK_SIZE = 10000;
const DUEL_ENGLISH_MIN_THRESHOLD = 1500;
const DUEL_ENGLISH_TARGET = 5000;
const COOLDOWN_DAYS = 29;

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function queryD1<T>(sql: string, isRemote: boolean): T[] {
  const flag = isRemote ? '--remote' : '--local';
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'DB', flag, '--json', '--command', sql],
    {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, CI: 'true' },
    }
  );
  const parsed = JSON.parse(out) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function queryD1Optional<T>(sql: string, isRemote: boolean): T[] {
  try {
    return queryD1<T>(sql, isRemote);
  } catch {
    return [];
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

function hasValidEnglishOptions(promptEn: string | null, optionsEnJson: string | null): boolean {
  if (!promptEn || !promptEn.trim() || !optionsEnJson) return false;
  try {
    const parsed = JSON.parse(optionsEnJson) as unknown;
    return (
      Array.isArray(parsed) &&
      parsed.length === 4 &&
      parsed.every((item) => typeof item === 'string' && item.trim().length > 0)
    );
  } catch {
    return false;
  }
}

function parseTargetDays(): number {
  const idx = process.argv.indexOf('--days');
  if (idx !== -1 && process.argv[idx + 1]) {
    const n = Number(process.argv[idx + 1]);
    if (Number.isInteger(n) && n >= 1 && n <= 90) return n;
  }
  return DEFAULT_TARGET_DAYS;
}

interface QuestionDbRow {
  id: string;
  category_id: string;
  difficulty: Difficulty;
  prompt: string;
  options_json: string;
  correct_index: number;
  prompt_en: string | null;
  options_en_json: string | null;
  visual_type: string | null;
}

function main() {
  const isRemote = process.argv.includes('--remote');
  const writeMode = process.argv.includes('--write');
  const targetDays = parseTargetDays();
  const mode = isRemote ? 'remote' : 'local';
  const flag = isRemote ? '--remote' : '--local';
  const today = getIsraelDateString(new Date());

  const games = queryD1<{ game_date: string; question_ids_json: string }>(
    'SELECT game_date, question_ids_json FROM daily_games ORDER BY game_date ASC',
    isRemote
  );

  const legacyWindowStart = shiftDateString(today, -COOLDOWN_DAYS);
  const legacyRecentGames = queryD1Optional<{ game_date: string; question_ids_json: string }>(
    `SELECT game_date, question_ids_json FROM legacy_daily_games WHERE game_date >= ${sqlStr(legacyWindowStart)} AND game_date <= ${sqlStr(today)} ORDER BY game_date ASC`,
    isRemote
  );

  const openReportRows = queryD1Optional<{ count: number }>(
    "SELECT COUNT(*) AS count FROM question_reports WHERE status = 'open'",
    isRemote
  );
  const openReportsCount = Number(openReportRows[0]?.count ?? 0);

  const rawQuestions = queryD1<QuestionDbRow>(
    "SELECT id, category_id, difficulty, prompt, options_json, correct_index, prompt_en, options_en_json, visual_type FROM questions WHERE active = 1 AND verification_status = 'verified'",
    isRemote
  );

  const eligibleQuestions = rawQuestions.filter(eligibleQuestionRow);
  const filteredOutByQuality = rawQuestions.length - eligibleQuestions.length;

  const gamesByDate = new Map<string, string[]>();
  const invalidScheduledDates: Array<{ gameDate: string; count: number }> = [];
  for (const g of games) {
    const ids = parseIds(g.question_ids_json);
    gamesByDate.set(g.game_date, ids);
    if (g.game_date >= today && ids.length !== DAILY_QUESTION_COUNT) {
      invalidScheduledDates.push({ gameDate: g.game_date, count: ids.length });
    }
  }

  const legacyByDate = new Map<string, string[]>();
  for (const g of legacyRecentGames) {
    legacyByDate.set(g.game_date, parseIds(g.question_ids_json));
  }

  const targetDates = Array.from({ length: targetDays }, (_, d) => shiftDateString(today, d));
  const missingBeforeWrite = targetDates.filter((date) => {
    const existing = gamesByDate.get(date);
    return !existing || existing.length !== DAILY_QUESTION_COUNT;
  });

  const writtenDates: string[] = [];

  if (writeMode && missingBeforeWrite.length > 0) {
    const pool: PoolQuestion[] = eligibleQuestions.map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      difficulty: r.difficulty,
    }));

    const sqlLines: string[] = [];

    for (const date of missingBeforeWrite) {
      // Never overwrite today if a row already exists (even if malformed, require explicit inspection)
      if (date === today && gamesByDate.has(today)) {
        continue;
      }

      const windowStart = shiftDateString(date, -COOLDOWN_DAYS);
      const windowEnd = shiftDateString(date, COOLDOWN_DAYS);

      const excludeWithLegacy = new Set<string>();
      const excludeDailyOnly = new Set<string>();

      for (const [otherDate, ids] of gamesByDate.entries()) {
        if (otherDate !== date && otherDate >= windowStart && otherDate <= windowEnd) {
          for (const id of ids) {
            excludeDailyOnly.add(id);
            excludeWithLegacy.add(id);
          }
        }
      }
      for (const [legacyDate, ids] of legacyByDate.entries()) {
        if (legacyDate >= windowStart && legacyDate <= date) {
          for (const id of ids) excludeWithLegacy.add(id);
        }
      }

      let chosen = assembleDailyGame(pool, `meah-bayom:${date}`, excludeWithLegacy);
      if (chosen.length !== DAILY_QUESTION_COUNT) {
        chosen = assembleDailyGame(pool, `meah-bayom:${date}`, excludeDailyOnly);
      }
      if (chosen.length !== DAILY_QUESTION_COUNT) {
        chosen = assembleDailyGame(pool, `meah-bayom:${date}`, new Set());
      }
      if (chosen.length !== DAILY_QUESTION_COUNT) {
        break;
      }

      const ids = chosen.map((q) => q.id);
      gamesByDate.set(date, ids);
      writtenDates.push(date);
      sqlLines.push(
        `INSERT OR IGNORE INTO daily_games (game_date, question_ids_json, status) VALUES (${sqlStr(date)}, ${sqlStr(JSON.stringify(ids))}, 'published');`
      );
    }

    if (sqlLines.length > 0) {
      const tmpDir = path.resolve(process.cwd(), 'data');
      fs.mkdirSync(tmpDir, { recursive: true });
      const sqlFile = path.join(tmpDir, 'extend-daily-games.sql');
      fs.writeFileSync(sqlFile, sqlLines.join('\n'), 'utf8');
      try {
        execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, `--file=${sqlFile}`], {
          stdio: 'pipe',
          env: { ...process.env, CI: 'true' },
        });
      } finally {
        fs.unlinkSync(sqlFile);
      }
    }
  }

  // Recompute runway metrics reflecting the final (post-write) state
  const usedInDaily = new Set<string>();
  const upcomingDailyIds = new Set<string>();
  const recent29Ids = new Set<string>();
  const allScheduledDates = Array.from(gamesByDate.keys()).sort();

  for (const date of allScheduledDates) {
    const ids = gamesByDate.get(date) ?? [];
    for (const id of ids) {
      usedInDaily.add(id);
      if (date >= today) upcomingDailyIds.add(id);
      if (date >= legacyWindowStart && date <= today) recent29Ids.add(id);
    }
  }
  for (const [, ids] of legacyByDate.entries()) {
    for (const id of ids) recent29Ids.add(id);
  }

  const totalByCat: Record<string, number> = {};
  const unusedByCat: Record<string, number> = {};
  const cooldownAvailByCat: Record<string, number> = {};

  for (const cat of CATEGORIES) {
    totalByCat[cat.id] = 0;
    unusedByCat[cat.id] = 0;
    cooldownAvailByCat[cat.id] = 0;
  }

  let duelHebrewEligibleCount = 0;
  let duelEnglishEligibleCount = 0;
  let missingEnglishCount = 0;

  for (const q of eligibleQuestions) {
    totalByCat[q.category_id] = (totalByCat[q.category_id] ?? 0) + 1;
    if (!usedInDaily.has(q.id)) {
      unusedByCat[q.category_id] = (unusedByCat[q.category_id] ?? 0) + 1;
    }
    if (!recent29Ids.has(q.id)) {
      cooldownAvailByCat[q.category_id] = (cooldownAvailByCat[q.category_id] ?? 0) + 1;
    }
    if (q.visual_type === null) {
      const hasEn = hasValidEnglishOptions(q.prompt_en, q.options_en_json);
      if (!hasEn) missingEnglishCount++;
      if (!upcomingDailyIds.has(q.id)) {
        duelHebrewEligibleCount++;
        if (hasEn) duelEnglishEligibleCount++;
      }
    }
  }

  let minUnusedDays = Infinity;
  const report = CATEGORIES.map((cat) => {
    const unused = unusedByCat[cat.id] ?? 0;
    const unusedDays = cat.dailyQuota > 0 ? Math.floor(unused / cat.dailyQuota) : 999;
    if (unusedDays < minUnusedDays) minUnusedDays = unusedDays;
    return {
      category: cat.id,
      nameHe: cat.nameHe,
      dailyQuota: cat.dailyQuota,
      totalVerified: totalByCat[cat.id] ?? 0,
      unusedFresh: unused,
      freshDaysLeft: unusedDays,
      cooldownAvailable: cooldownAvailByCat[cat.id] ?? 0,
    };
  });

  const missingFutureDates = targetDates.filter((date) => {
    const existing = gamesByDate.get(date);
    return !existing || existing.length !== DAILY_QUESTION_COUNT;
  });

  const futureScheduledDays = allScheduledDates.filter((date) => {
    const ids = gamesByDate.get(date);
    return date >= today && ids !== undefined && ids.length === DAILY_QUESTION_COUNT;
  }).length;

  const lastScheduledDate = allScheduledDates.length > 0 ? allScheduledDates[allScheduledDates.length - 1] : null;
  const minFreshDaysLeft = minUnusedDays === Infinity ? 0 : minUnusedDays;
  const bankGrowthRemaining = Math.max(0, TARGET_BANK_SIZE - eligibleQuestions.length);
  const needsScheduleExtend = missingFutureDates.length > 0;
  const needsEnglishBackfill = missingEnglishCount > 0;
  const needsBankGrowth = eligibleQuestions.length < TARGET_BANK_SIZE || minFreshDaysLeft < FRESH_DAYS_REPLENISH_THRESHOLD;
  const needsNewQuestions = needsBankGrowth || duelEnglishEligibleCount < DUEL_ENGLISH_MIN_THRESHOLD;
  const needsReportReview = openReportsCount > 0;

  console.log(
    JSON.stringify(
      {
        mode,
        today,
        dailyQuestionCount: DAILY_QUESTION_COUNT,
        targetDays,
        totalVerifiedQuestions: rawQuestions.length,
        eligibleVerifiedQuestions: eligibleQuestions.length,
        targetBankSize: TARGET_BANK_SIZE,
        bankGrowthRemaining,
        filteredOutByQuality,
        duelHebrewEligibleCount,
        duelEnglishEligibleCount,
        duelEligibleCount: duelEnglishEligibleCount,
        missingEnglishCount,
        openReportsCount,
        scheduledDaysCount: allScheduledDates.length,
        futureScheduledDays,
        lastScheduledDate,
        missingFutureDatesCount: missingFutureDates.length,
        missingFutureDates,
        invalidScheduledDates,
        writtenDatesCount: writtenDates.length,
        writtenDates,
        minFreshDaysLeft,
        freshDaysThreshold: FRESH_DAYS_REPLENISH_THRESHOLD,
        duelEnglishMinThreshold: DUEL_ENGLISH_MIN_THRESHOLD,
        duelEnglishTarget: DUEL_ENGLISH_TARGET,
        needsScheduleExtend,
        needsEnglishBackfill,
        needsBankGrowth,
        needsNewQuestions,
        needsReportReview,
        needsReplenish: needsNewQuestions,
        categories: report,
      },
      null,
      2
    )
  );
}

main();
