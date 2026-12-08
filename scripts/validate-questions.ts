import fs from 'node:fs';
import path from 'node:path';
import { assembleDailyGame, computeContentHash } from '../shared/gameLogic';
import { CATEGORIES, DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import { shiftDateString } from '../shared/israelTime';
import type { BuiltQuestion } from './build-question-bank';
import { loadTranslations } from './translations';

function normalizeForLeakCheck(s: string): string {
  return s
    .replace(/["'״׳()[\],.?!:;\-–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function detectDirectAnswerLeak(prompt: string, options: [string, string, string, string], correctIndex: number): string | null {
  const nPrompt = normalizeForLeakCheck(prompt);
  const correct = options[correctIndex] ?? '';
  const nCorrect = normalizeForLeakCheck(correct);
  if (nCorrect.length < 3 || /^\d+$/.test(nCorrect)) return null;

  const distractors = options.filter((_, idx) => idx !== correctIndex);
  const anyDistractorInPrompt = distractors.some((d) => {
    const nd = normalizeForLeakCheck(d);
    return nd.length >= 3 && nPrompt.includes(nd);
  });

  // Check whole-word or direct substring inclusion of full answer (when not an "X or Y" comparison question)
  if (!anyDistractorInPrompt) {
    const paddedPrompt = ` ${nPrompt} `;
    if (paddedPrompt.includes(` ${nCorrect} `)) {
      return `Full answer "${correct}" appears in prompt`;
    }
  }
  return null;
}

function main() {
  const filePath = path.resolve(process.cwd(), 'data/questions.json');
  if (!fs.existsSync(filePath)) {
    console.error('data/questions.json not found. Run npm run questions:build first.');
    process.exit(1);
  }

  const questions = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BuiltQuestion[];
  const errors: string[] = [];

  if (questions.length < 3000) {
    errors.push(`Expected at least 3,000 questions, got ${questions.length}`);
  }

  const seenHash = new Set<string>();
  const idxCounts = [0, 0, 0, 0];
  const diffCounts: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const catCounts: Record<string, number> = {};
  let visualCount = 0;
  let onlyCorrectParensCount = 0;

  for (const q of questions) {
    const h = computeContentHash(q.prompt);
    if (seenHash.has(h)) {
      errors.push(`Duplicate prompt hash for ${q.id}: ${q.prompt}`);
    }
    seenHash.add(h);

    if (!Array.isArray(q.options) || q.options.length !== 4 || new Set(q.options).size !== 4) {
      errors.push(`Invalid options on ${q.id}`);
    }
    if (q.correctIndex < 0 || q.correctIndex > 3) {
      errors.push(`Invalid correctIndex on ${q.id}`);
    } else {
      idxCounts[q.correctIndex]++;
    }
    if (!q.explanation || !q.sourceName) {
      errors.push(`Missing explanation or source on ${q.id}`);
    }

    const leakMsg = detectDirectAnswerLeak(q.prompt, q.options, q.correctIndex);
    if (leakMsg) {
      errors.push(`Answer leak on ${q.id}: ${leakMsg} | Prompt: ${q.prompt}`);
    }

    const correctHasParens = /\([^)]+\)/.test(q.options[q.correctIndex] ?? '');
    const distractorsWithParens = q.options.filter(
      (opt, idx) => idx !== q.correctIndex && /\([^)]+\)/.test(opt)
    ).length;
    if (correctHasParens && distractorsWithParens === 0) {
      onlyCorrectParensCount++;
    }

    diffCounts[q.difficulty]++;
    catCounts[q.categoryId] = (catCounts[q.categoryId] ?? 0) + 1;
    if (q.visualType) visualCount++;
  }

  // Check correct index balance (within 22% - 28%)
  for (let i = 0; i < 4; i++) {
    const pct = (idxCounts[i] / questions.length) * 100;
    if (pct < 22 || pct > 28) {
      errors.push(`Unbalanced correctIndex[${i}]: ${pct.toFixed(1)}%`);
    }
  }

  // Check 30-day category quotas
  for (const cat of CATEGORIES) {
    const have = catCounts[cat.id] ?? 0;
    const need30 = cat.dailyQuota * 30;
    if (have < need30) {
      errors.push(`Category ${cat.id} (${cat.nameHe}) has ${have}, needs at least ${need30} for 30 days`);
    }
  }

  // Simulate 30 consecutive daily games with zero repeats!
  const pool = questions.map((q) => ({
    id: q.id,
    categoryId: q.categoryId,
    difficulty: q.difficulty,
  }));
  const usedAcross30 = new Set<string>();
  const startDate = '2026-12-07';

  for (let day = 0; day < 30; day++) {
    const date = shiftDateString(startDate, day);
    const chosen = assembleDailyGame(pool, `meah-bayom:${date}`, usedAcross30);
    if (chosen.length !== DAILY_QUESTION_COUNT) {
      errors.push(`Day ${day + 1} (${date}) only assembled ${chosen.length} questions`);
    }
    for (const q of chosen) {
      if (usedAcross30.has(q.id)) {
        errors.push(`Repeated question ${q.id} on day ${day + 1}`);
      }
      usedAcross30.add(q.id);
    }
  }

  // English translations: optional per question, but when present they must be structurally safe.
  // Missing translation is allowed (the app falls back to Hebrew for that question).
  const translations = loadTranslations();
  const questionIds = new Set(questions.map((q) => q.id));
  const translationsFile = path.resolve(process.cwd(), 'data/translations-en.json');
  const rawTranslations = fs.existsSync(translationsFile)
    ? (JSON.parse(fs.readFileSync(translationsFile, 'utf8')) as Record<string, unknown>)
    : {};
  let translatedCount = 0;
  for (const id of Object.keys(rawTranslations)) {
    if (!questionIds.has(id)) continue; // stale entry for a removed question: ignored
    if (!translations[id]) {
      errors.push(`Malformed English translation for ${id} (fix or remove it)`);
    } else {
      translatedCount++;
    }
  }
  console.log(`English translations valid: ${translatedCount}/${questions.length}`);

  if (onlyCorrectParensCount > 5) {
    errors.push(
      `Too many questions where ONLY the correct answer has parentheses: ${onlyCorrectParensCount} (max 5)`
    );
  }

  console.log('=== Question Bank Validation Summary ===');
  console.log(`Total questions: ${questions.length}`);
  console.log(`Visual questions: ${visualCount}`);
  console.log(`Only-correct-has-parens count: ${onlyCorrectParensCount}`);
  console.log(`Difficulty breakdown:`, diffCounts);
  console.log(`CorrectIndex balance:`, idxCounts);
  console.log(`30-day simulation unique questions used: ${usedAcross30.size}/3000`);

  if (errors.length > 0) {
    console.error(`\nValidation FAILED with ${errors.length} issue(s):`);
    for (const e of errors.slice(0, 25)) console.error(` - ${e}`);
    process.exit(1);
  }

  console.log('\nValidation PASSED with 0 errors!');
}

main();
