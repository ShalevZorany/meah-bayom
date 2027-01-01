import { useSyncExternalStore } from 'react';

export type ConsentChoice = 'granted' | 'denied' | null;
const key = 'mb.analyticsConsent.v1';
function read(): ConsentChoice {
  try {
    const value = localStorage.getItem(key);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch { return null; }
}
let choice = read();
const listeners = new Set<() => void>();
export function getConsent(): ConsentChoice { return choice; }
export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function clearAnalyticsCookies() {
  try {
    for (const pair of document.cookie.split(';')) {
      const name = pair.trim().split('=')[0];
      if (name === '_ga' || name.startsWith('_ga_')) {
        const expiry = '=; Max-Age=0; Path=/';
        document.cookie = name + expiry;
        document.cookie = name + expiry + '; Domain=' + location.hostname;
      }
    }
  } catch { /* storage may be unavailable */ }
}
export function chooseConsent(value: Exclude<ConsentChoice, null>) {
  choice = value;
  if (value === 'denied') clearAnalyticsCookies();
  try { localStorage.setItem(key, value); } catch { /* Current tab preference still works. */ }
  for (const listener of listeners) listener();
}
window.addEventListener('storage', (event) => {
  if (event.key !== key && event.key !== null) return;
  const next = read();
  if (choice !== next) {
    choice = next;
    if (next !== 'granted') clearAnalyticsCookies();
    for (const listener of listeners) listener();
  }
});
export function useConsent() { return useSyncExternalStore(subscribeConsent, getConsent); }
