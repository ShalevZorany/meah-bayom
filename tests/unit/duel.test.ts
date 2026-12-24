import { expect, it } from 'vitest';
import { compare, points } from '../../shared/duel';

it('awards 10 plus the seconds on the server clock only for correct answers', () => {
  for (let second = 0; second <= 30; second++) {
    const ms = second * 1000;
    expect(points(ms, true)).toBe(40 - second);
    expect(points(ms, false)).toBe(0);
    if (second < 30) expect(points(ms + 999, true)).toBe(40 - second);
  }
  for (const ms of [-1, 30001, NaN, Infinity]) expect(points(ms, true)).toBe(0);
});
it('breaks ties by accuracy and then total correct response time', () => {
  const a = { name: 'A', avatar: 'owl', score: 80, hits: 3, time: 20000, answered: true };
  expect(compare(a, { ...a, score: 81 })).toBeLessThan(0);
  expect(compare(a, { ...a, hits: 2, time: 100 })).toBeGreaterThan(0);
  expect(compare(a, { ...a, time: 21000 })).toBeGreaterThan(0);
  expect(compare(a, a)).toBe(0);
});
