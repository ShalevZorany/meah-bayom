import fs from 'node:fs';
import path from 'node:path';
import { assembleDailyGame, computeContentHash } from '../shared/gameLogic';
import { CATEGORIES, DAILY_QUESTION_COUNT, type Difficulty } from '../shared/types';
import { shiftDateString } from '../shared/israelTime';
import {
  cleanOptionLength,
  hasAcronymInitialsLeak,
  hasLengthOutlierCue,
  hasObviousAnswerCue,
  hasOnlyCorrectParenthetical,
} from '../shared/questionQuality';
import type { BuiltQuestion } from './build-question-bank';
import { loadTranslations } from './translations';

const DUEL_POOL_MIN_THRESHOLD = 1500;

const ALLOWED_DUPLICATE_WORDS = new Set([
  'לה לה',
  'קרובים קרובים',
  'תחזור תחזור',
  'שוטי שוטי',
  'לילה לילה',
  'סוף סוף',
  'קיש קיש',
  'יום יום',
  'דבר דבר',
  'טוב טוב',
  'רגע רגע',
  'פעם פעם',
  'שוב שוב',
  'לאט לאט',
  'אט אט',
  'ישר ישר',
  'בין בין',
  'בא בא',
  'בה בה',
  'לה לנד',
  'בי בי',
  'גו גו',
  'בלה בלה',
  'בוм בום',
  'בום בום',
]);

function normalizeForLeakCheck(s: string): string {
  return s
    .replace(/["'״׳()[\],.?!:;\-–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function detectDirectAnswerLeak(
  prompt: string,
  options: [string, string, string, string],
  correctIndex: number
): string | null {
  const nPrompt = normalizeForLeakCheck(prompt);
  const correct = options[correctIndex] ?? '';
  const nCorrect = normalizeForLeakCheck(correct);
  if (nCorrect.length < 3 || /^\d+$/.test(nCorrect)) return null;

  const distractors = options.filter((_, idx) => idx !== correctIndex);
  const anyDistractorInPrompt = distractors.some((d) => {
    const nd = normalizeForLeakCheck(d);
    return nd.length >= 3 && nPrompt.includes(nd);
  });

  if (!anyDistractorInPrompt) {
    const paddedPrompt = ` ${nPrompt} `;
    if (paddedPrompt.includes(` ${nCorrect} `)) {
      return `Full answer "${correct}" appears in prompt`;
    }
  }
  return null;
}

function detectTemplateTypo(prompt: string): string | null {
  if (/^[A-Za-z]/.test(prompt.trim())) {
    return 'Prompt starts with a Latin letter instead of Hebrew';
  }
  if (/\([^)]*\)\s*\([^)]*\)/.test(prompt)) {
    return 'Double consecutive parentheses in prompt';
  }
  const dupPrefixMatch = prompt.match(/[בהלמכ]([^\s"״׳,.:;?!()]{3,})\s+\1(?:\s|$|[,.?!])/);
  if (dupPrefixMatch) {
    return `Duplicate word with prefix: "${dupPrefixMatch[0].trim()}"`;
  }
  const dupExactMatch = prompt.match(/(?:^|\s)([^\s"״׳,.:;?!()]{2,})\s+\1(?=\s|$|[,.?!])/);
  if (dupExactMatch) {
    const pair = `${dupExactMatch[1]} ${dupExactMatch[1]}`;
    if (!ALLOWED_DUPLICATE_WORDS.has(pair)) {
      return `Duplicate adjacent word: "${pair}"`;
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
  const catStrictlyLongest: Record<string, number> = {};
  let visualCount = 0;
  let totalStrictlyLongest = 0;
  let acronymLeakCount = 0;
  let lengthOutlierCount = 0;
  let onlyCorrectParensCount = 0;
  let templateTypoCount = 0;

  for (const q of questions) {
    const h = computeContentHash(q.prompt);
    if (seenHash.has(h)) {
      errors.push(`Duplicate prompt hash for ${q.id}: ${q.prompt}`);
    }
    seenHash.add(h);

    if (!Array.isArray(q.options) || q.options.length !== 4 || new Set(q.options).size !== 4) {
      errors.push(`Invalid options on ${q.id}`);
      continue;
    }
    if (q.correctIndex < 0 || q.correctIndex > 3) {
      errors.push(`Invalid correctIndex on ${q.id}`);
      continue;
    }
    idxCounts[q.correctIndex]++;

    if (!q.explanation || !q.sourceName) {
      errors.push(`Missing explanation or source on ${q.id}`);
    }

    const leakMsg = detectDirectAnswerLeak(q.prompt, q.options, q.correctIndex);
    if (leakMsg) {
      errors.push(`Answer leak on ${q.id}: ${leakMsg} | Prompt: ${q.prompt}`);
    }

    const typoMsg = detectTemplateTypo(q.prompt);
    if (typoMsg) {
      templateTypoCount++;
      errors.push(`Prompt phrasing error on ${q.id}: ${typoMsg} | Prompt: ${q.prompt}`);
    }

    const qText = { prompt: q.prompt, options: q.options, correctIndex: q.correctIndex };
    if (hasAcronymInitialsLeak(qText)) {
      acronymLeakCount++;
      errors.push(`Acronym initials leak on ${q.id}: ${q.prompt} -> ${q.options[q.correctIndex]}`);
    }
    if (hasLengthOutlierCue(qText)) {
      lengthOutlierCount++;
      errors.push(`Option length outlier on ${q.id}: ${q.prompt} | lens=${q.options.map(cleanOptionLength).join(',')}`);
    }
    if (hasOnlyCorrectParenthetical(qText)) {
      onlyCorrectParensCount++;
      errors.push(`Only correct option has parentheses on ${q.id}: ${q.options[q.correctIndex]}`);
    }
    if (hasObviousAnswerCue(qText) && !hasAcronymInitialsLeak(qText) && !hasLengthOutlierCue(qText) && !hasOnlyCorrectParenthetical(qText)) {
      errors.push(`Obvious answer cue (e.g. symbol/atomic number) on ${q.id}: ${q.prompt}`);
    }

    const lens = q.options.map(cleanOptionLength);
    const maxDist = Math.max(...lens.filter((_, idx) => idx !== q.correctIndex));
    if (lens[q.correctIndex] > maxDist) {
      totalStrictlyLongest++;
      catStrictlyLongest[q.categoryId] = (catStrictlyLongest[q.categoryId] ?? 0) + 1;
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

  // Check aggregate length bias (correct strictly longest should stay near ~25%, never >30% overall or >34% in any category)
  const overallLongestPct = (totalStrictlyLongest / questions.length) * 100;
  if (overallLongestPct > 30) {
    errors.push(`Overall correct-is-longest bias too high: ${overallLongestPct.toFixed(1)}% (max 30%)`);
  }
  for (const cat of CATEGORIES) {
    const total = catCounts[cat.id] ?? 0;
    if (total >= 50) {
      const pct = ((catStrictlyLongest[cat.id] ?? 0) / total) * 100;
      if (pct > 34) {
        errors.push(`Category ${cat.id} correct-is-longest bias too high: ${pct.toFixed(1)}% (max 34%)`);
      }
    }
  }

  // Check 30-day category quotas (Daily 20 format)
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
  const startDate = '2026-12-27';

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

  // English translations: optional per question, but required for Live Duels (non-visual + 4 EN options).
  const translations = loadTranslations();
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const translationsFile = path.resolve(process.cwd(), 'data/translations-en.json');
  const rawTranslations = fs.existsSync(translationsFile)
    ? (JSON.parse(fs.readFileSync(translationsFile, 'utf8')) as Record<string, unknown>)
    : {};
  let translatedCount = 0;
  let duelHebrewEligibleCount = 0;
  let duelEligibleCount = 0;
  let enCueWarnings = 0;
  for (const q of questions) {
    if (q.visualType === null) duelHebrewEligibleCount++;
  }
  for (const id of Object.keys(rawTranslations)) {
    const q = questionMap.get(id);
    if (!q) continue;
    const tr = translations[id];
    if (!tr) {
      errors.push(`Malformed English translation for ${id} (fix or remove it)`);
    } else {
      translatedCount++;
      const hasEnCue = hasObviousAnswerCue({ prompt: tr.promptEn, options: tr.optionsEn, correctIndex: q.correctIndex });
      if (hasEnCue) {
        enCueWarnings++;
      } else if (q.visualType === null) {
        duelEligibleCount++;
      }
    }
  }
  if (duelEligibleCount < DUEL_POOL_MIN_THRESHOLD) {
    errors.push(`Live Duel eligible EN pool too small: ${duelEligibleCount} (min ${DUEL_POOL_MIN_THRESHOLD})`);
  }
  const missingEnglishCount = Math.max(0, duelHebrewEligibleCount - duelEligibleCount);
  console.log(
    `English translations valid: ${translatedCount}/${questions.length} (Live Duel HE: ${duelHebrewEligibleCount}, Live Duel EN: ${duelEligibleCount}, missing EN: ${missingEnglishCount}, EN cue notices: ${enCueWarnings})`
  );

  const expected30DayTotal = 30 * DAILY_QUESTION_COUNT;
  console.log('=== Question Bank Validation Summary ===');
  console.log(`Total questions: ${questions.length}`);
  console.log(`Visual questions: ${visualCount}`);
  console.log(`Correct strictly longest: ${totalStrictlyLongest}/${questions.length} (${overallLongestPct.toFixed(1)}%)`);
  console.log(
    `Quality errors -> acronymLeaks: ${acronymLeakCount}, lengthOutliers: ${lengthOutlierCount}, onlyCorrectParens: ${onlyCorrectParensCount}, templateTypos: ${templateTypoCount}`
  );
  console.log(`Difficulty breakdown:`, diffCounts);
  console.log(`CorrectIndex balance:`, idxCounts);
  console.log(`30-day simulation unique questions used: ${usedAcross30.size}/${expected30DayTotal}`);

  if (errors.length > 0) {
    console.error(`\nValidation FAILED with ${errors.length} issue(s):`);
    for (const e of errors.slice(0, 35)) console.error(` - ${e}`);
    process.exit(1);
  }

  console.log('\nValidation PASSED with 0 errors!');
}

main();
