import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadTranslations } from './translations';

// Updates ONLY the English columns of existing questions (never touches Hebrew content or daily schedules).
const flag = process.argv.includes('--remote') ? '--remote' : '--local';
const sql = (v: string) => `'${v.replace(/'/g, "''")}'`;
const t = loadTranslations();
const ids = Object.keys(t);
const dir = path.resolve(process.cwd(), 'data');
for (let i = 0; i < ids.length; i += 250) {
  const lines = ids.slice(i, i + 250).map((id) => {
    const x = t[id];
    return `UPDATE questions SET prompt_en=${sql(x.promptEn)}, options_en_json=${sql(JSON.stringify(x.optionsEn))}, explanation_en=${sql(x.explanationEn)}, source_name_en=${sql(x.sourceNameEn)} WHERE id=${sql(id)};`;
  });
  const f = path.join(dir, `tr-chunk-${i}.sql`);
  fs.writeFileSync(f, lines.join('\n'), 'utf8');
  try {
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', flag, `--file=${f}`], { stdio: 'pipe', env: { ...process.env, CI: 'true' } });
    console.log(`Translations applied ${Math.min(i + 250, ids.length)}/${ids.length}`);
  } finally {
    fs.unlinkSync(f);
  }
}
