import { describe, expect, it } from 'vitest';
import {
  formatHebrewDate,
  getIsraelDateString,
  getIsraelMonthStart,
  getIsraelWeekStart,
  getMsUntilNextIsraelMidnight,
  shiftDateString,
} from '../../shared/israelTime';

describe('Israel Timezone & DST Handling (Asia/Jerusalem)', () => {
  it('rolls over at exact midnight Israel Winter Time (IST, UTC+2)', () => {
    // 2026-12-07 21:59:59 UTC = 2026-12-07 23:59:59 IST
    const beforeMidnight = new Date('2026-12-07T21:59:59Z');
    // 2026-12-07 22:00:00 UTC = 2026-12-08 00:00:00 IST
    const atMidnight = new Date('2026-12-07T22:00:00Z');

    expect(getIsraelDateString(beforeMidnight)).toBe('2026-12-07');
    expect(getIsraelDateString(atMidnight)).toBe('2026-12-08');
  });

  it('rolls over at exact midnight Israel Summer Time (IDT, UTC+3)', () => {
    // 2026-07-15 20:59:59 UTC = 2026-07-15 23:59:59 IDT
    const beforeMidnight = new Date('2026-07-15T20:59:59Z');
    // 2026-07-15 21:00:00 UTC = 2026-07-16 00:00:00 IDT
    const atMidnight = new Date('2026-07-15T21:00:00Z');

    expect(getIsraelDateString(beforeMidnight)).toBe('2026-07-15');
    expect(getIsraelDateString(atMidnight)).toBe('2026-07-16');
  });

  it('handles spring-forward DST transition day (23-hour day) accurately', () => {
    // Israel DST starts last Friday before April 2: 2026-03-27 at 02:00 IST -> 03:00 IDT
    // At 2026-03-27 00:00:00 IST (= 2026-03-26 22:00:00Z), next midnight is 23 hours later (2026-03-27 21:00:00Z)
    const startOfSpringDay = new Date('2026-03-26T22:00:00Z');
    expect(getIsraelDateString(startOfSpringDay)).toBe('2026-03-27');
    const ms = getMsUntilNextIsraelMidnight(startOfSpringDay);
    const hours = ms / (1000 * 60 * 60);
    expect(hours).toBeGreaterThan(22.99);
    expect(hours).toBeLessThan(23.01);
  });

  it('handles fall-back DST transition day (25-hour day) accurately', () => {
    // Israel DST ends last Sunday of October: 2026-10-25 at 02:00 IDT -> 01:00 IST
    // At 2026-10-25 00:00:00 IDT (= 2026-10-24 21:00:00Z), next midnight is 25 hours later (2026-10-25 22:00:00Z)
    const startOfFallDay = new Date('2026-10-24T21:00:00Z');
    expect(getIsraelDateString(startOfFallDay)).toBe('2026-10-25');
    const ms = getMsUntilNextIsraelMidnight(startOfFallDay);
    const hours = ms / (1000 * 60 * 60);
    expect(hours).toBeGreaterThan(24.99);
    expect(hours).toBeLessThan(25.01);
  });

  it('computes Israel week start (Sunday), month start, shiftDateString, and Hebrew date', () => {
    // 2026-12-07 is Monday -> Israel week starts Sunday 2026-12-06
    expect(getIsraelWeekStart('2026-12-07')).toBe('2026-12-06');
    expect(getIsraelMonthStart('2026-12-07')).toBe('2026-12-01');
    expect(shiftDateString('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatHebrewDate('2026-12-07')).toContain('2026');
  });
});
