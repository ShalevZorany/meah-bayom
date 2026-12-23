import { createRequire } from 'node:module';
const WebSocket = createRequire(import.meta.url)('ws');
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const url = 'http://localhost:5187';
const tokens = await Promise.all(
  [0, 1, 2, 3, 4].map(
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
    if (d.error) w.lastError = d.error;
  });
  return w;
}

async function until(cb) {
  for (let i = 0; i < 300; i++) {
    if (cb()) return;
    await sleep(50);
  }
  throw Error(String(cb));
}

// 1) 2-player private room with host disconnect/resume + Ready handshake
let a = connect(0),
  b = connect(1);
await until(() => a.online && b.online);
a.action('join', { private: true });
await until(() => a.duel?.code);
const room = a.duel.code;
a.close();
await sleep(600);
a = connect(0);
await until(() => a.online);
a.action('join', { code: room, resume: true });
await until(() => a.duel?.phase === 'waiting' && a.duel.code === room);
b.action('join', { code: room });
await until(() => a.duel?.lobby?.length === 2 && b.duel?.lobby?.length === 2);
a.action('ready', { ready: true });
await until(() => b.duel?.lobby?.filter((m) => m.ready).length === 1);
b.action('ready', { ready: true });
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
await sleep(600);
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
a.close();
b.close();

// 2) 4-player private room + 5th player rejected as 'full' + mid-game leave continues
const p = [0, 1, 2, 3].map((i) => connect(i));
const extra = connect(4);
await until(() => p.every((w) => w.online) && extra.online);
p[0].action('join', { private: true });
await until(() => p[0].duel?.code);
const code4 = p[0].duel.code;
for (let i = 1; i < 4; i++) p[i].action('join', { code: code4 });
await until(() => p.every((w) => w.duel?.lobby?.length === 4));
extra.action('join', { code: code4 });
await until(() => extra.lastError === 'full');
for (let i = 0; i < 4; i++) p[i].action('ready', { ready: true });
await until(() => p.every((w) => w.duel?.phase === 'play' && w.duel.players?.length === 4));
const m4 = p[0].duel.match;
// Player 3 leaves mid-game; remaining 3 keep playing
p[3].action('leave', { match: m4 });
await until(() => p[0].duel?.players?.some((x) => x.left) && p[0].duel.phase === 'play');
// Players 1 and 2 leave so player 0 wins
p[2].action('leave', { match: m4 });
p[1].action('leave', { match: m4 });
await until(() => p[0].duel?.phase === 'done' && p[0].duel.outcome === 1);
console.log('2p + 4p private lobby, Ready handshake, full rejection, resume, leave continuation and rematch passed');
for (const w of p) w.close();
extra.close();
