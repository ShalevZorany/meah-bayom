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
    expect(t).toEqual({ source: null, platform: 'web', version: null, visit: null, test: 1 });
  });
  it('does not guess a legacy platform and keeps retry keys stable', () => {
    const t = tags(new Request('https://example.org/api/live'));
    expect(t.platform).toBeNull();
    expect(fact('id', 'game_start', 'private', 'g', 'p', t)[0]).toBe('id');
  });
});
