import fs from 'node:fs';
import path from 'node:path';
import { computeContentHash, createSeededRng, seededShuffle } from '../shared/gameLogic';
import { CATEGORIES, type Difficulty, type VerificationStatus, type VisualType } from '../shared/types';
import type { RawQuestionItem } from './datasets/types';

import { buildGeographyQuestions } from './datasets/geography';
import { buildScienceQuestions } from './datasets/science';
import { buildNatureQuestions } from './datasets/nature';
import { buildTechQuestions } from './datasets/tech';
import { buildSportsQuestions } from './datasets/sports';
import { buildFoodQuestions } from './datasets/food';
import { buildFoodExtraQuestions } from './datasets/food_extra';
import { buildHealthQuestions } from './datasets/health';
import { buildGeneralQuestions } from './datasets/general';
import { buildCinemaQuestions } from './datasets/cinema';
import { buildMusicQuestions } from './datasets/music';
import { buildHebrewQuestions } from './datasets/hebrew';
import { buildIsraelCultureQuestions } from './datasets/israel_culture';
import { buildIsraeliEntertainmentQuestions } from './datasets/israeli_entertainment';
import { buildHistoryQuestions } from './datasets/history';
import { buildPoliticsQuestions } from './datasets/politics';
import { buildFunGeneralAndBibleQuestions } from './datasets/fun_general_bible';
import { buildFunIsraelEntertainmentQuestions } from './datasets/fun_israel_entertainment';
import { buildFunGlobalPopAndTechQuestions } from './datasets/fun_global_pop_tech';
import { buildFunGrowth202612Questions } from './datasets/fun_growth_2026_12';
import { buildFunGrowth202612BQuestions } from './datasets/fun_growth_2026_12_b';

export interface BuiltQuestion {
  id: string;
  categoryId: string;
  difficulty: Difficulty;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  sourceName: string;
  sourceUrl: string | null;
  visualType: VisualType;
  visualPayload: string | null;
  verificationStatus: VerificationStatus;
  contentHash: string;
}

function stripParenthetical(s: string): string {
  return s.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

function normalizeUnbalancedParens(
  correct: string,
  distractors: string[]
): { correct: string; distractors: string[] } {
  const all = [correct, ...distractors];
  const withParensCount = all.filter((opt) => /\([^)]+\)/.test(opt)).length;
  // If some options (1..3) have parenthetical explanations/translations and not all 4,
  // strip parentheticals so the correct answer never stands out visually.
  if (withParensCount > 0 && withParensCount < 4) {
    const stripped = all.map(stripParenthetical);
    if (stripped.every((s) => s.length >= 2) && new Set(stripped).size === 4) {
      return { correct: stripped[0], distractors: stripped.slice(1) };
    }
  }
  return { correct, distractors };
}

function main() {
  const allRaw: RawQuestionItem[] = [
    ...buildGeneralQuestions(),
    ...buildHealthQuestions(),
    ...buildScienceQuestions(),
    ...buildGeographyQuestions(),
    ...buildTechQuestions(),
    ...buildCinemaQuestions(),
    ...buildMusicQuestions(),
    ...buildSportsQuestions(),
    ...buildNatureQuestions(),
    ...buildFoodQuestions(),
    ...buildFoodExtraQuestions(),
    ...buildHebrewQuestions(),
    ...buildIsraelCultureQuestions(),
    ...buildIsraeliEntertainmentQuestions(),
    ...buildHistoryQuestions(),
    ...buildPoliticsQuestions(),
    ...buildFunGeneralAndBibleQuestions(),
    ...buildFunIsraelEntertainmentQuestions(),
    ...buildFunGlobalPopAndTechQuestions(),
    ...buildFunGrowth202612Questions(),
    ...buildFunGrowth202612BQuestions(),
  ];

  const seenHashes = new Set<string>();
  const built: BuiltQuestion[] = [];
  let dupCount = 0;
  let invalidCount = 0;

  // Balance correctIndex evenly across 0, 1, 2, 3 while keeping distractor order shuffled
  const correctIdxCounts = [0, 0, 0, 0];

  for (let i = 0; i < allRaw.length; i++) {
    const item = allRaw[i];
    const prompt = item.prompt?.trim();
    const correct = item.correct?.trim();
    if (!prompt || !correct || !Array.isArray(item.distractors) || item.distractors.length !== 3) {
      invalidCount++;
      continue;
    }

    const rawDistractors = item.distractors.map((d) => String(d).trim());
    const normalized = normalizeUnbalancedParens(correct, rawDistractors);
    const finalCorrect = normalized.correct;
    const distractors = normalized.distractors;
    const uniqueOpts = new Set([finalCorrect, ...distractors]);
    if (uniqueOpts.size !== 4 || distractors.some((d) => !d)) {
      invalidCount++;
      continue;
    }

    const contentHash = computeContentHash(prompt);
    if (seenHashes.has(contentHash)) {
      dupCount++;
      continue;
    }
    seenHashes.add(contentHash);

    const rng = createSeededRng(`opt:${contentHash}`);
    const shuffledDistractors = seededShuffle(distractors, rng);

    // Pick target slot with smallest count so distribution is exact ~25% per slot
    let targetSlot = 0;
    for (let s = 1; s < 4; s++) {
      if (correctIdxCounts[s] < correctIdxCounts[targetSlot]) {
        targetSlot = s;
      }
    }
    // Tie-break deterministically with rng
    const minVal = correctIdxCounts[targetSlot];
    const tiedSlots = [0, 1, 2, 3].filter((s) => correctIdxCounts[s] === minVal);
    targetSlot = tiedSlots[Math.floor(rng() * tiedSlots.length)];
    correctIdxCounts[targetSlot]++;

    const options: string[] = [];
    let dCursor = 0;
    for (let s = 0; s < 4; s++) {
      if (s === targetSlot) {
        options.push(finalCorrect);
      } else {
        options.push(shuffledDistractors[dCursor++]);
      }
    }

    built.push({
      id: `q_${item.categoryId}_${contentHash.slice(0, 10)}`,
      categoryId: item.categoryId,
      difficulty: item.difficulty,
      prompt,
      options: options as [string, string, string, string],
      correctIndex: targetSlot,
      explanation: item.explanation.trim(),
      sourceName: item.sourceName.trim(),
      sourceUrl: item.sourceUrl?.trim() || null,
      visualType: item.visualType ?? null,
      visualPayload: item.visualPayload ?? null,
      verificationStatus: item.verificationStatus ?? 'verified',
      contentHash,
    });
  }

  const outDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'questions.json');
  fs.writeFileSync(outPath, JSON.stringify(built, null, 2), 'utf8');

  console.log(`\nBuilt ${built.length} unique questions -> ${outPath}`);
  console.log(`Skipped duplicates: ${dupCount}, invalid: ${invalidCount}`);
  console.log(`Correct index distribution: ${JSON.stringify(correctIdxCounts)}`);

  const byCat: Record<string, { total: number; easy: number; medium: number; hard: number; visual: number }> = {};
  for (const cat of CATEGORIES) {
    byCat[cat.id] = { total: 0, easy: 0, medium: 0, hard: 0, visual: 0 };
  }
  for (const q of built) {
    if (!byCat[q.categoryId]) byCat[q.categoryId] = { total: 0, easy: 0, medium: 0, hard: 0, visual: 0 };
    byCat[q.categoryId].total++;
    byCat[q.categoryId][q.difficulty]++;
    if (q.visualType) byCat[q.categoryId].visual++;
  }
  console.table(byCat);
}

main();
