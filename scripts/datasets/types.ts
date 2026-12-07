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

/**
 * Helper to pick 3 distinct plausible distractors from a pool, excluding the correct answer,
 * deterministically based on index.
 */
export function pickDistractors(
  pool: string[],
  correct: string,
  seedIdx: number
): [string, string, string] {
  const filtered = pool.filter((item) => item !== correct);
  const picked: string[] = [];
  const step = Math.max(1, (seedIdx * 7 + 3) % Math.max(1, filtered.length));
  let cursor = (seedIdx * 13 + 5) % Math.max(1, filtered.length);
  let guard = 0;
  while (picked.length < 3 && guard < filtered.length * 3) {
    const candidate = filtered[cursor % filtered.length];
    if (candidate && !picked.includes(candidate)) {
      picked.push(candidate);
    }
    cursor += step;
    guard++;
  }
  return [picked[0] || 'אחר', picked[1] || 'לא ידוע', picked[2] || 'אף אחת מהתשובות'];
}
