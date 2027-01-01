import { getIsraelDateString } from '../shared/israelTime';

export type Tags = ReturnType<typeof tags>;
export function tags(req: Request) {
  const url = new URL(req.url);
  const read = (key: string) => req.headers.get('X-MB-' + key) || url.searchParams.get(key);
  const version = read('version');
  const visit = read('visit');
  const source = read('source');
  // Previous native builds used URLSession and bearer authentication.
  // Never persist a raw User-Agent, URL or IP address as an analytics attribute.
  const legacyIOS = /^MeahBaYom\/[0-9.]+ CFNetwork\//i.test(req.headers.get('User-Agent') ?? '')
    && /^Bearer /i.test(req.headers.get('Authorization') ?? '');
  const legacyWeb = req.headers.get('Origin') === url.origin && req.headers.get('Sec-Fetch-Site') === 'same-origin';
  const platform = read('platform') ?? (legacyIOS ? 'ios' : legacyWeb ? 'web' : null);
  const consent = platform === 'ios' || read('consent') === '1';
  return {
    consent,
    platform: platform === 'ios' || platform === 'web' || platform === 'android' || platform === 'pwa' ? platform : null,
    version: version && /^[0-9.]{1,24}$/.test(version) ? version : null,
    source: consent && source && /^(direct|invite|share|search|social|referral|campaign|app)$/.test(source) ? source : null,
    visit: consent && visit && /^[a-f0-9-]{36}$/i.test(visit) ? visit : null,
    test: Number(read('test') === '1' || ['localhost', '127.0.0.1'].includes(url.hostname)),
  };
}

export function fact(
  id: string,
  event: string,
  mode: string,
  game: string | null,
  player: string | null,
  t?: Tags,
  n: number | null = null,
  correct: number | null = null,
  seconds: number | null = null,
  day = getIsraelDateString(),
) {
  return Object.assign([
    id,
    day,
    event,
    mode,
    game,
    player,
    t?.platform ?? null,
    t?.version ?? null,
    t?.source ?? null,
    t?.visit ?? null,
    n,
    correct,
    seconds,
    t?.test ?? 0,
  ], { allowed: t?.consent === true });
}
export const insertFact =
  'INSERT OR IGNORE INTO mb_events(id,day,event,mode,game,player,platform,version,source,visit,n,correct,seconds,test) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?';
export async function excluded(db: D1Database, id: string) {
  return !!(await db.prepare('SELECT 1 FROM mb_excluded WHERE user_id=?').bind(id).first());
}
