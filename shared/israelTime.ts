export const ISRAEL_TIMEZONE = 'Asia/Jerusalem';

/**
 * Returns YYYY-MM-DD for a given Date in Israel timezone (Asia/Jerusalem),
 * automatically handling Israel Summer Time (IDT, UTC+3) and Winter Time (IST, UTC+2).
 */
export function getIsraelDateString(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISRAEL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Formats an Israel YYYY-MM-DD date string into standard Israeli numeric format DD.MM.YYYY (LTR).
 */
export function formatIsraelShortDate(gameDate: string): string {
  const parts = gameDate.split('-');
  if (parts.length !== 3) return gameDate;
  const [y, m, d] = parts;
  return `${d}.${m}.${y}`;
}

/**
 * Formats an Israel YYYY-MM-DD date string into readable Hebrew date (e.g., "יום שני, 7 בדצמבר 2026").
 */
export function formatHebrewDate(gameDate: string): string {
  const [y, m, d] = gameDate.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: ISRAEL_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(utcNoon);
}

/**
 * Formats an Israel YYYY-MM-DD date string into readable English date (e.g., "Monday, December 7, 2026").
 */
export function formatEnglishDate(gameDate: string): string {
  const [y, m, d] = gameDate.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: ISRAEL_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(utcNoon);
}

/**
 * Adds or subtracts calendar days from a YYYY-MM-DD string.
 */
export function shiftDateString(gameDate: string, deltaDays: number): string {
  const [y, m, d] = gameDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Returns Israel local time components (hour, minute, second) for a Date.
 */
export function getIsraelTimeParts(now: Date = new Date()): {
  date: string;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ISRAEL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = Number(get('hour')) % 24;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour,
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

/**
 * Computes exact milliseconds until the next midnight (00:00:00) in Asia/Jerusalem,
 * accurately handling 23-hour spring-forward and 25-hour fall-back DST transition days.
 */
export function getMsUntilNextIsraelMidnight(now: Date = new Date()): number {
  const today = getIsraelDateString(now);
  const tomorrow = shiftDateString(today, 1);

  // Binary search in [now, now + 26h] for the exact second where Israel date becomes tomorrow
  let lo = now.getTime();
  let hi = lo + 26 * 60 * 60 * 1000;

  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (getIsraelDateString(new Date(mid)) >= tomorrow) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return Math.max(0, hi - now.getTime());
}

/**
 * Returns the start date (Sunday) of the Israel week containing gameDate.
 */
export function getIsraelWeekStart(gameDate: string): string {
  const [y, m, d] = gameDate.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayOfWeek = utcNoon.getUTCDay(); // 0 = Sunday in Israel
  return shiftDateString(gameDate, -dayOfWeek);
}

/**
 * Returns YYYY-MM-01 for the month containing gameDate.
 */
export function getIsraelMonthStart(gameDate: string): string {
  return `${gameDate.slice(0, 7)}-01`;
}
