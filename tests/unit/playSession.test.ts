import { describe, expect, it } from 'vitest';
import { missedQuestions, nextQuestion, nextRound, pendingChoice, questionDeadline, secondsRemaining, startQuestion } from '../../src/lib/playSession';
import { DAILY_QUESTION_COUNT, QUESTIONS_PER_ROUND, ROUNDS_PER_DAY, type ClientQuestion } from '../../shared/types';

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
  it('opens rounds in order, including boards with answers saved ahead of a gap', () => {
    const second = QUESTIONS_PER_ROUND + 2;
    const qs = board(2, second);
    expect(startQuestion(qs).order).toBe(2);
    expect(startQuestion(qs, 2).order).toBe(2);
    expect(startQuestion(qs, 3).order).toBe(2);
    expect(nextRound(qs, 1)).toBeUndefined();
    const unlocked = board(second);
    expect(startQuestion(unlocked, 1).order).toBe(1);
    expect(startQuestion(unlocked, 2).order).toBe(second);
    expect(startQuestion(unlocked, 3).order).toBe(second);
    expect(nextRound(unlocked, 1)?.order).toBe(second);
    expect(startQuestion(board()).order).toBe(1);
    expect(startQuestion(board(), 3).order).toBe(2 * QUESTIONS_PER_ROUND + 1);
  });
  it('wraps to skipped questions then offers the summary even from mid-round', () => {
    const qs = board(2, 4, 16);
    expect(nextQuestion(qs, qs[9], true)?.order).toBe(2);
    expect(nextQuestion(qs, qs[2], true)?.order).toBe(4);
    expect(nextQuestion(board(), board()[1], true)).toBeUndefined();
    expect(nextQuestion(board(), board()[0], false)?.order).toBe(2);
    expect(nextQuestion(board(), board()[9], false)).toBeUndefined();
  });
  it('continues in an earlier unfinished round after the last round', () => {
    expect(nextRound(board(2, 8), ROUNDS_PER_DAY)?.order).toBe(2);
    expect(nextRound(board(2, 2 * QUESTIONS_PER_ROUND + 2), 2)?.order).toBe(2);
    expect(nextRound(board(), ROUNDS_PER_DAY)).toBeUndefined();
  });
  it('only reviews answered misses and timeouts with known correct answers', () => {
    const answers = [
      { answered: false }, { answered: true, isCorrect: true, selectedIndex: 1, correctIndex: 1 },
      { answered: true, isCorrect: false, selectedIndex: 0, correctIndex: 1 },
      { answered: true, isCorrect: false, timedOut: true, correctIndex: 2 },
    ] as ClientQuestion[];
    expect(missedQuestions(answers)).toEqual(answers.slice(2));
  });
  it('pauses time between questions and preserves the deadline on reload', () => {
    const end = questionDeadline(null, 5000);
    expect(secondsRemaining(questionDeadline(String(end), 30000), 30000)).toBe(35);
    expect(secondsRemaining(end, 64999)).toBe(1);
    expect(secondsRemaining(end, 65000)).toBe(0);
    expect(secondsRemaining(questionDeadline(String(end), 80000), 80000)).toBe(0);
    expect(secondsRemaining(questionDeadline(null, 80000), 80000)).toBe(60);
    expect(questionDeadline('invalid', 5000)).toBe(end);
    expect(secondsRemaining(questionDeadline('paused:20000', 80000), 80000)).toBe(20);
    expect(secondsRemaining(questionDeadline('paused:0', 80000), 80000)).toBe(0);
  });
});

