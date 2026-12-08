import fs from 'node:fs';
import path from 'node:path';

export interface EnglishTranslation {
  promptEn: string;
  optionsEn: [string, string, string, string];
  explanationEn: string;
  sourceNameEn: string;
}

export function translationsPath(): string {
  return path.resolve(process.cwd(), 'data/translations-en.json');
}

/**
 * Loads data/translations-en.json (keyed by question id).
 * Only structurally valid entries are returned; anything else is silently skipped
 * so the game safely falls back to Hebrew for that question.
 */
export function loadTranslations(): Record<string, EnglishTranslation> {
  const p = translationsPath();
  if (!fs.existsSync(p)) return {};
  const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, Partial<EnglishTranslation>>;
  const out: Record<string, EnglishTranslation> = {};
  for (const [id, t] of Object.entries(raw)) {
    if (
      t &&
      typeof t.promptEn === 'string' && t.promptEn.trim() &&
      typeof t.explanationEn === 'string' && t.explanationEn.trim() &&
      typeof t.sourceNameEn === 'string' && t.sourceNameEn.trim() &&
      Array.isArray(t.optionsEn) && t.optionsEn.length === 4 &&
      t.optionsEn.every((o) => typeof o === 'string' && o.trim()) &&
      new Set(t.optionsEn).size === 4
    ) {
      out[id] = t as EnglishTranslation;
    }
  }
  return out;
}
