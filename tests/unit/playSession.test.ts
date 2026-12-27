import { describe, expect, it } from 'vitest';
import { missedQuestions, nextQuestion, pendingChoice, secondsRemaining, startQuestion } from '../../src/lib/playSession';
import { DAILY_QUESTION_COUNT, QUESTIONS_PER_ROUND, type ClientQuestion } from '../../shared/types';

const board = (...open: number[]) => Array.from({ length: DAILY_QUESTION_COUNT }, (_, i) => ({
  order: i + 1, round: 1 + Math.floor(i / QUESTIONS_PER_ROUND), answered: !open.includes(i + 1),
}));

describe('daily play', () => {
  it('restores a pending choice, including the first option and timeout', () => {
    expect(['0', '1', '2', '3', 'timeout'].map(pendingChoice)).toEqual([0, 1, 2, 3, 'timeout']);
    for (const value of [null, '', '01', ' 1', '4', '-1', '0.5', 'null', 'paused:30']) {
      expect(pendingChoice(value)).toBeNull();
    }
  });
  it('resumes at the first open question and reviews finished days in order', () => {
    const qs = board(11,12,13);
    expect(startQuestion(qs).order).toBe(11);
    expect(nextQuestion(qs, qs[9], true)?.order).toBe(11);
    expect(nextQuestion(board(), board()[19], true)).toBeUndefined();
    expect(startQuestion(board()).order).toBe(1);
    expect(nextQuestion(board(), board()[9], false)?.order).toBe(11);
    expect(nextQuestion(board(), board()[19], false)).toBeUndefined();
  });
  it('only reviews answered misses and timeouts with known correct answers', () => {
    const answers = [
      { answered: false }, { answered: true, isCorrect: true, selectedIndex: 1, correctIndex: 1 },
      { answered: true, isCorrect: false, selectedIndex: 0, correctIndex: 1 },
      { answered: true, isCorrect: false, timedOut: true, correctIndex: 2 },
    ] as ClientQuestion[];
    expect(missedQuestions(answers)).toEqual(answers.slice(2));
  });
  it('counts down an absolute deadline, including extra time', () => {
    expect(secondsRemaining(35000, 5000)).toBe(30);
    expect(secondsRemaining(65000, 5000)).toBe(60);
    expect(secondsRemaining(65000, 64999)).toBe(1);
    expect(secondsRemaining(65000, 65001)).toBe(0);
  });
});

