import { apkLaunch } from './android';
import { version } from '../game-version.json';
import type { Duel } from '../../shared/duel';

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
export function isShareVisitor(): boolean {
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
const tags = {
  platform: apkLaunch ? 'android' : 'web',
  version,
  source: apkLaunch && source !== 'invite' ? 'app' : source,
  visit: crypto.randomUUID(),
  test: testing ? '1' : '0',
};
export const liveQuery = new URLSearchParams(tags).toString();
export const measurementHeaders = Object.fromEntries(Object.entries(tags).map(([k, v]) => ['X-MB-' + k, v]));
let owner: string | null = null;
let enabled: boolean | undefined;
let entered = false;
let lastScreen: Params['screen_name'];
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
    if (payload) outbox.set(key, payload);
  }
} catch {
  /* private browsing */
}
let sending = false;
async function flush() {
  if (!enabled || sending || !outbox.size) return;
  sending = true;
  try {
    for (const [key, value] of outbox) {
      if (!enabled) break;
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

export function identify(user: { id: string; measurementExcluded?: boolean } | null) {
  owner = user?.id ?? null;
  enabled = !user?.measurementExcluded;
  try {
    if (user?.measurementExcluded) localStorage.setItem('mb.optout', '1');
    else if (user) localStorage.removeItem('mb.optout');
    else if (localStorage.getItem('mb.optout')) enabled = false;
  } catch {
    /* storage is optional */
  }
  Reflect.set(window, 'ga-disable-' + property, (testing && !qa) || !enabled);
  if (!enabled) pending = [];
}

export function initAnalytics(
  id: string | null | undefined,
  user: { id: string; measurementExcluded?: boolean } | null,
) {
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
      client_platform: tags.platform,
      game_version: tags.version,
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
    headers: measurementHeaders,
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
  since = playing && !document.hidden ? now : undefined;
  void flush();
}
export function play(mode?: string, id?: string) {
  if (mode === playing && id === game) return;
  tick();
  if (playing) trackEvent('play_exit');
  playing = mode;
  game = id;
  since = mode && !document.hidden ? performance.now() : undefined;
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
