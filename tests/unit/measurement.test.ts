import { describe, expect, it } from 'vitest';
import { tags, fact } from '../../worker/measurement';
import { readFileSync } from 'node:fs';
describe('measurement boundaries', () => {
  it('loads no unconditional production tag', () => {
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/gtag|G-SZ0NHF1L7V|googletagmanager/);
  });
  it('excludes local clients and discards unrecognized source identifiers', () => {
    const t = tags(
      new Request('http://127.0.0.1/api/live?source=private&test=0&version=person&platform=web'),
    );
    expect(t).toEqual({ consent:false, source: null, platform: 'web', version: null, visit: null, test: 1 });
  });
  it('does not guess a legacy platform and keeps retry keys stable', () => {
    const t = tags(new Request('https://example.org/api/live'));
    expect(t.platform).toBeNull();
    expect(fact('id', 'game_start', 'private', 'g', 'p', t)[0]).toBe('id');
  });
});

it('recognizes old first-party transports while leaving version unknown', () => {
  const url = 'https://example.org/api/game/answer';
  const web = tags(new Request(url, { headers: { Origin: 'https://example.org', 'Sec-Fetch-Site': 'same-origin' } }));
  expect(web.platform).toBe('web');
  const ios = tags(new Request(url, { headers: { Authorization:'Bearer mock', 'User-Agent':'MeahBaYom/21 CFNetwork/1 Darwin/1' } }));
  expect(ios.platform).toBe('ios');
  expect(ios.version).toBeNull();
  expect(JSON.stringify(ios)).not.toContain('Darwin');
});

it.each(['android','pwa','web','ios'])('keeps %s attribution on HTTP and live connections', (platform) => {
  const url = 'https://example.org/api/live';
  for (const request of [
    new Request(url, { headers: { 'X-MB-platform': platform, 'X-MB-source': 'app', 'X-MB-consent': '1' } }),
    new Request(url + '?platform=' + platform + '&source=app&consent=1'),
  ]) expect(tags(request)).toMatchObject({platform,source:'app'});
});

it('denies optional measurement before web consent, preserving native iOS behavior', () => {
  const no = tags(new Request('https://example.org/api/live?platform=web&source=invite&visit=01234567-0123-1234-1234-012345678901&consent=0'));
  expect(no).toMatchObject({ consent: false, source: null, visit: null });
  expect(fact('id','visit','other',null,null,no).allowed).toBe(false);
  const yes = tags(new Request('https://example.org/api/live?platform=web&source=invite&consent=1'));
  expect(yes).toMatchObject({ consent: true, source: 'invite' });
  expect(fact('id','visit','other',null,null,yes).allowed).toBe(true);
  expect(tags(new Request('https://example.org/api/live?platform=ios')).consent).toBe(true);
});
