import { isStandaloneWebApp } from './pwa';
import { apkLaunch } from './android';
import { version } from '../game-version.json';
import type { Duel } from '../../shared/duel';
import { getConsent, subscribeConsent } from './consent';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

type Params = Record<string, string | number | boolean>;
const qa = import.meta.env.DEV && location.hostname === '127.0.0.1' && location.search.includes('qa_debug=1');
const property = qa ? 'G-TEC89YFMBY' : 'G-SZ0NHF1L7V';
const testing = location.hostname !== 'meah-bayom.connection-lab-il.workers.dev' || navigator.webdriver;
const query = new URLSearchParams(location.search);
const arrivedFromShare = query.get('src') === 'share' || query.get('utm_source') === 'share';
if (arrivedFromShare) {
  try { sessionStorage.setItem('mb_from_share', '1'); } catch { /* optional */ }
}
function isShareVisitor(): boolean {
  if (arrivedFromShare) return true;
  try { return sessionStorage.getItem('mb_from_share') === '1'; } catch { return false; }
}
let shareStartLogged = false;
export function markShareGameStart() {
  if (shareStartLogged || !isShareVisitor()) return;
  shareStartLogged = true;
  trackEvent('share_game_start', { mode: 'daily' });
}
const source = query.has('duel')
  ? 'invite'
  : arrivedFromShare
    ? 'share'
    : query.has('utm_source')
      ? 'campaign'
      : !document.referrer
        ? 'direct'
        : /google\.|bing\./.test(document.referrer)
          ? 'search'
          : /facebook\.|instagram\.|t\.co\//.test(document.referrer)
            ? 'social'
            : 'referral';
// Older APKs returned the same hardcoded version across multiple releases.
function readApkVersion(): string | undefined {
  try {
    const raw = window.MeahAndroid?.getVersion?.();
    if (!raw) return;
    const info = JSON.parse(raw);
    if (info?.versionSource === 'build' && typeof info.name === 'string'
      && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(info.name)) return info.name;
  } catch { /* Keep measuring even if a legacy bridge fails. */ }
}
const apkVersion = apkLaunch ? readApkVersion() : undefined;
const tags = {
  platform: apkLaunch ? 'android' : isStandaloneWebApp() ? 'pwa' : 'web',
  version,
  source: apkLaunch && source !== 'invite' ? 'app' : source,
  visit: crypto.randomUUID(),
  test: testing ? '1' : '0',
};
function requestTags() {
  const allowed = getConsent() === 'granted' && !!enabled;
  return allowed ? { ...tags, consent: '1' } : { platform: tags.platform, version: tags.version, test: tags.test, consent: '0' };
}
export const liveQuery = () => new URLSearchParams(requestTags()).toString();
export const measurementHeaders = () => Object.fromEntries(Object.entries(requestTags()).map(([k, v]) => ['X-MB-' + k, v]));
let owner: string | null = null;
let enabled: boolean | undefined;
type AnalyticsUser = { id: string; measurementExcluded?: boolean } | null;
let currentUser: AnalyticsUser;
let measurementId: string | null | undefined;
let identified = false;
let entered = false;
let lastScreen: Params['screen_name'] | undefined;
let pending: [string, Params][] = [];
let playing: string | undefined;
let game: string | undefined;
let since: number | undefined;
const outbox = new Map<string, string>();
const prefix = 'mb.engagement.';
try {
  for (const key of Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .slice(-200)) {
    const payload = localStorage.getItem(key);
    if (payload && getConsent() === 'granted') outbox.set(key, payload);
    else if (payload) localStorage.removeItem(key);
  }
} catch {
  /* private browsing */
}
let sending = false;
async function flush() {
  if (!enabled || getConsent() !== 'granted' || sending || !outbox.size) return;
  sending = true;
  try {
    for (const [key, value] of outbox) {
      if (!enabled || getConsent() !== 'granted') break;
      const { body, headers } = JSON.parse(value);
      if (body.owner != null && body.owner !== owner) continue;
      const res = await fetch('/api/engagement', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok && res.status !== 400) break;
      outbox.delete(key);
      try {
        localStorage.removeItem(key);
      } catch {
        /* memory only */
      }
    }
  } catch {
    /* retry on foreground, connectivity or timer */
  } finally {
    sending = false;
  }
}

export function identify(user: AnalyticsUser) {
  currentUser = user;
  identified = true;
  owner = user?.id ?? null;
  enabled = !user?.measurementExcluded;
  try {
    if (user?.measurementExcluded) localStorage.setItem('mb.optout', '1');
    else if (user) localStorage.removeItem('mb.optout');
    else if (localStorage.getItem('mb.optout')) enabled = false;
  } catch {
    /* storage is optional */
  }
  enabled = getConsent() === 'granted' && enabled;
  Reflect.set(window, 'ga-disable-' + property, (testing && !qa) || !enabled);
  if (!enabled) pending = [];
  window.dispatchEvent(new Event('mb:measurement-preference'));
}

export function initAnalytics(
  id: string | null | undefined,
  user: { id: string; measurementExcluded?: boolean } | null,
) {
  measurementId = id;
  identify(user);
  if (!enabled) return;
  if ((qa || (!testing && id === property)) && !window.gtag) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      window.dataLayer!.push(arguments);
    };
    window.gtag('js', new Date());
    if (qa) window.gtag('set', 'debug_mode', true);
    window.gtag('config', property, {
      ...(qa ? { debug_mode: true } : {}),
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      client_platform: tags.platform,
      game_version: tags.version,
      ...(apkVersion ? { apk_version: apkVersion } : {}),
      page_location: location.origin + location.pathname + (apkLaunch ? '?android=1' : ''),
      page_referrer: document.referrer.split('?')[0],
    });
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + property;
    document.head.appendChild(script);
  }
  if (!entered) {
    entered = true;
    trackEvent('visit');
    if (arrivedFromShare) trackEvent('share_landing', { mode: 'daily' });
    if (apkLaunch) trackEvent('android_apk_open');
  }
  for (const [name, p] of pending.splice(0)) trackEvent(name, p);
  void flush();
}

export function trackEvent(name: string, params: Params = {}) {
  if (getConsent() !== 'granted') return;
  if (enabled === undefined) {
    pending.push([name, params]);
    return;
  }
  if (!enabled) return;
  if (name === 'screen_view') {
    if (lastScreen === params.screen_name) return;
    lastScreen = params.screen_name;
  }
  const event = name === 'share_copied' ? 'share' : name;
  const id = crypto.randomUUID();
  const mode = params.mode ?? playing ?? 'other';
  if (!testing || qa)
    window.gtag?.('event', event, {
      ...params,
      ...(qa ? { debug_mode: true } : {}),
      mode,
      game_id: game,
      event_id: id,
      client_platform: tags.platform,
      traffic_source_group: tags.source,
      game_version: tags.version,
      ...(apkVersion ? { apk_version: apkVersion } : {}),
    });
  if (
    ![
      'visit',
      'play_open',
      'active_time',
      'play_exit',
      'share', 'share_clicked', 'share_completed',
      'share_whatsapp', 'share_telegram', 'share_x', 'share_facebook', 'share_instagram', 'share_copy',
      'challenge_created', 'share_landing', 'share_game_start',
      'guest_save_shown', 'guest_save_accepted', 'guest_save_dismissed',
      'reminder_enabled', 'reminder_disabled', 'install_clicked', 'apk_download_clicked', 'day_after_return',
      'login',
      'sign_up',
      'client_error',
    ].includes(event)
  )
    return;
  const value = JSON.stringify({
    body: { id, event, owner, mode, game, seconds: params.seconds },
    headers: measurementHeaders(),
  });
  const key = prefix + id;
  outbox.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* memory only */
  }
  void flush();
}

function tick() {
  const now = performance.now();
  if (since !== undefined && now - since > 50)
    trackEvent('active_time', { seconds: Math.min(30, (now - since) / 1000) });
  since = enabled && playing && !document.hidden ? now : undefined;
  void flush();
}
export function play(mode?: string, id?: string) {
  if (mode === playing && id === game) return;
  tick();
  if (playing) trackEvent('play_exit');
  playing = mode;
  game = id;
  since = enabled && mode && !document.hidden ? performance.now() : undefined;
  if (mode) trackEvent('play_open');
}

const seen = new Set<string>();
export function liveMetric(d?: Duel | null) {
  if (!d?.match) {
    if (game) play();
    return;
  }
  if (d.phase !== 'done') play(d.mode ?? 'unknown', d.match);
  const key = [d.match, d.phase, d.round].join(':');
  if (seen.has(key)) return;
  seen.add(key);
  if (d.phase === 'ready') trackEvent('game_start', { participants: d.players?.length ?? 0 });
  if (d.phase === 'review')
    trackEvent('question_answered', {
      question_order: d.round!,
      is_correct: Number(d.selected === d.correct),
      timed_out: Number(d.selected === undefined),
    });
  if (d.phase === 'done') {
    trackEvent(d.quit || d.players?.[0].left ? 'game_abandoned' : 'game_completed');
    play();
  }
}
subscribeConsent(() => {
  if (getConsent() !== 'granted') {
    enabled = false;
    pending = [];
    since = undefined;
    entered = false;
    lastScreen = undefined;
    outbox.clear();
    try {
      for (const key of Object.keys(localStorage).filter(k => k.startsWith(prefix))) localStorage.removeItem(key);
    } catch { /* storage unavailable */ }
    Reflect.set(window, 'ga-disable-' + property, true);
    window.dispatchEvent(new Event('mb:measurement-preference'));
  } else if (identified) {
    initAnalytics(measurementId, currentUser);
    since = enabled && playing && !document.hidden ? performance.now() : undefined;
  } else {
    enabled = undefined;
  }
});

let errorReports = 0;
function reportClientError(errorType: string) {
  if (errorReports >= 5 || !enabled) return;
  errorReports += 1;
  trackEvent('client_error', { error_type: errorType });
}
window.addEventListener('error', () => reportClientError('runtime'));
window.addEventListener('unhandledrejection', () => reportClientError('promise'));
window.addEventListener('online', flush);
window.addEventListener('pagehide', tick);
document.addEventListener('visibilitychange', tick);
setInterval(tick, 15000);
