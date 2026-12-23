import { createRequire } from 'node:module';
const WebSocket = createRequire(import.meta.url)('ws');
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
const url = 'http://localhost:5187';
const tokens = await Promise.all(
  [0, 1].map(
    async () =>
      (
        await (
          await fetch(url + '/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              nickname: 'יריב' + Math.floor(Math.random() * 1000000),
              avatarId: 'owl',
            }),
          })
        ).json()
      ).sessionToken,
  ),
);
assert(tokens.every(Boolean));
function connect(i) {
  const w = new WebSocket('ws://localhost:5187/api/live', {
    headers: { Authorization: 'Bearer ' + tokens[i] },
  });
  w.action = (action, fields = {}) => w.send(JSON.stringify({ action, ...fields }));
  w.on('open', () => w.action('lang', { en: i === 1 }));
  w.on('message', (m) => {
    const d = JSON.parse(m);
    Object.assign(w, d);
    if (d.error) console.log(d.error);
  });
  return w;
}
async function until(cb) {
  for (let i = 0; i < 250; i++) {
    if (cb()) return;
    await sleep(50);
  }
  throw Error(String(cb));
}
let a = connect(0),
  b = connect(1);
await until(() => a.online && b.online);
a.action('join', { private: true });
await until(() => a.duel?.code);
const room = a.duel.code;
// Host leaves the page (for example to share the link) and returns: the room must survive.
a.close();
await sleep(800);
a = connect(0);
await until(() => a.online);
a.action('join', { code: room, resume: true });
await until(() => a.duel?.phase === 'waiting' && a.duel.code === room);
b.action('join', { code: a.duel.code });
await until(() => b.duel?.phase === 'play' && a.duel?.phase === 'play');
assert(!b.duel.ranked);
assert(!('correct' in b.duel));
const match = a.duel.match;
a.action('answer', { match, round: 1, choice: 1 });
a.action('answer', { match, round: 1, choice: 2 });
await until(() => b.duel.players[1].answered);
assert.equal(a.duel.selected, 1);
assert(!('selected' in b.duel));
assert.equal(b.duel.players[1].score, 0);
a.close();
await sleep(800);
a = connect(0);
await until(() => a.duel?.match === match);
assert.equal(a.duel.selected, 1);
b.action('leave', { match });
await until(() => a.duel?.outcome === 1 && b.duel?.outcome === -1);
a.action('join', { again: true });
b.action('join', { again: true });
await until(() => a.duel?.phase === 'ready' && b.duel?.phase === 'ready');
assert(!a.duel.ranked);
a.action('leave', { match: a.duel.match });
await until(() => b.duel?.outcome === 1);
a.action('table', { period: 'day' });
await until(() => a.history);
assert.equal(a.history.length, 2);
console.log('Private, hidden answer, duplicate, resume, leave, rematch and daily table passed');
a.close();
b.close();
