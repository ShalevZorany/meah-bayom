import type { Difficulty, VerificationStatus, VisualType } from '../../shared/types';

export interface RawQuestionItem {
  categoryId: string;
  difficulty: Difficulty;
  prompt: string;
  correct: string;
  distractors: [string, string, string];
  explanation: string;
  sourceName: string;
  sourceUrl?: string;
  visualType?: VisualType;
  visualPayload?: string;
  verificationStatus?: VerificationStatus;
}

function cleanLen(s: string): number {
  return [...s.normalize('NFC').replace(/[\u0591-\u05BD\u05BF-\u05C2\u05C4-\u05C5\u05C7]/gu, '').trim()].length;
}

/**
 * Helper to pick 3 distinct plausible distractors from a pool, excluding the correct answer,
 * deterministically based on index, while preferring distractors with similar text length
 * so the correct option never stands out visually.
 */
export function pickDistractors(
  pool: string[],
  correct: string,
  seedIdx: number
): [string, string, string] {
  const uniqueFiltered = Array.from(new Set(pool.filter((item) => item && item !== correct)));
  const targetLen = cleanLen(correct);

  // Sort candidates by closest length to `correct` (stable deterministic tie-breaker by original order)
  const sortedByLen = uniqueFiltered
    .map((item, idx) => ({ item, idx, diff: Math.abs(cleanLen(item) - targetLen) }))
    .sort((a, b) => a.diff - b.diff || a.idx - b.idx)
    .map((x) => x.item);

  // Pick from the closest-length band (at least 8 items or 45% of pool) for natural variety + length parity
  const bandSize = Math.min(sortedByLen.length, Math.max(8, Math.ceil(sortedByLen.length * 0.45)));
  const band = sortedByLen.slice(0, bandSize);

  const picked: string[] = [];
  const step = Math.max(1, (seedIdx * 7 + 3) % Math.max(1, band.length));
  let cursor = (seedIdx * 13 + 5) % Math.max(1, band.length);
  let guard = 0;
  while (picked.length < 3 && guard < band.length * 3) {
    const candidate = band[cursor % band.length];
    if (candidate && !picked.includes(candidate)) {
      picked.push(candidate);
    }
    cursor += step;
    guard++;
  }
  // Fallback across full sorted list if band had fewer than 3 distinct items
  for (const candidate of sortedByLen) {
    if (picked.length >= 3) break;
    if (!picked.includes(candidate)) picked.push(candidate);
  }

  return [picked[0] || 'אחר', picked[1] || 'לא ידוע', picked[2] || 'אף אחת מהתשובות'];
}
