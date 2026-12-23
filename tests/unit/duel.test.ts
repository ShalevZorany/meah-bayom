import { expect, it } from 'vitest';
import { compare, points } from '../../shared/duel';

it('scores the inclusive boundaries of each five-second interval', () => {
  expect(
    [-1, 0, 5000, 5001, 10000, 10001, 15000, 15001, 20000, 20001, 25000, 25001, 30000, 30001].map(
      points,
    ),
  ).toEqual([0, 40, 40, 35, 35, 30, 30, 25, 25, 20, 20, 15, 15, 0]);
});
it('breaks ties by accuracy and then total correct response time', () => {
  const a = { name: 'A', avatar: 'owl', score: 80, hits: 3, time: 20000, answered: true };
  expect(compare(a, { ...a, score: 81 })).toBeLessThan(0);
  expect(compare(a, { ...a, hits: 2, time: 100 })).toBeGreaterThan(0);
  expect(compare(a, { ...a, time: 21000 })).toBeGreaterThan(0);
  expect(compare(a, a)).toBe(0);
});
