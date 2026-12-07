import { execFileSync } from 'node:child_process';
import { CATEGORIES } from '../shared/types';

function queryD1<T>(sql: string, isRemote: boolean): T[] {
  const flag = isRemote ? '--remote' : '--local';
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'DB', flag, '--json', '--command', sql],
    { encoding: 'utf8', env: { ...process.env, CI: 'true' } }
  );
  const parsed = JSON.parse(out) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function main() {
  const isRemote = process.argv.includes('--remote');
  const mode = isRemote ? 'remote' : 'local';

  const games = queryD1<{ game_date: string; question_ids_json: string }>(
    'SELECT game_date, question_ids_json FROM daily_games ORDER BY game_date ASC',
    isRemote
  );

  const usedIds = new Set<string>();
  for (const g of games) {
    try {
      const ids = JSON.parse(g.question_ids_json) as string[];
      for (const id of ids) usedIds.add(id);
    } catch {
      // ignore malformed
    }
  }

  const questions = queryD1<{ id: string; category_id: string; difficulty: string }>(
    "SELECT id, category_id, difficulty FROM questions WHERE active = 1 AND verification_status = 'verified'",
    isRemote
  );

  const totalByCat: Record<string, number> = {};
  const unusedByCat: Record<string, number> = {};

  for (const cat of CATEGORIES) {
    totalByCat[cat.id] = 0;
    unusedByCat[cat.id] = 0;
  }

  for (const q of questions) {
    totalByCat[q.category_id] = (totalByCat[q.category_id] ?? 0) + 1;
    if (!usedIds.has(q.id)) {
      unusedByCat[q.category_id] = (unusedByCat[q.category_id] ?? 0) + 1;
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
    };
  });

  const lastScheduledDate = games.length > 0 ? games[games.length - 1].game_date : null;
  const needsReplenish = minUnusedDays < 20;

  console.log(
    JSON.stringify(
      {
        mode,
        totalVerifiedQuestions: questions.length,
        scheduledDaysCount: games.length,
        lastScheduledDate,
        minFreshDaysLeft: minUnusedDays === Infinity ? 0 : minUnusedDays,
        needsReplenish,
        categories: report,
      },
      null,
      2
    )
  );
}

main();
