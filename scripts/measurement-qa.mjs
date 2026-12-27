import WebSocket from 'ws';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const url = 'http://127.0.0.1:5179/api/';
const run = Date.now();
async function api(path, token, body, platform = 'web') {
  const r = await fetch(url + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-MB-platform': platform,
      'X-MB-test': '1',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(path + ' ' + r.status + ' ' + (await r.text()));
  return r.json();
}
const players = [];
for (let i = 0; i < 4; i++) players.push(await api('auth/register', null, { nickname: 'qa' + run + i }));
async function daily() {
  const token = players[0].sessionToken;
  const {progress,questions} = await api('game/today',token);
  const start = (user,i) => api('game/turn', user, {questionOrder:i,questionId:questions[i-1].id,gameDate:progress.gameDate});
  for (let i = 1; i <= 20; i++) {
    await start(token,i);
    const a = () =>
      api('game/answer', token, { questionOrder: i, selectedIndex: i % 4 }, i > 10 ? 'ios' : 'web');
    const result = await a();
    assert.equal(result.progress.answeredCount, i);
    if (i === 10) {
      assert.equal((await a()).alreadyAnswered, true);
      assert.equal((await api('game/today', token)).progress.answeredCount, 10);
    }
  }
  await start(players[1].sessionToken,1);
  await api('game/answer', players[1].sessionToken, { questionOrder: 1, selectedIndex: 0 });
  console.log('daily complete, duplicate, resume, abandonment', run);
}
const wait = async (f) => {
  for (let n = 0; n < 250; n++) {
    if (f()) return;
    await delay(50);
  }
  throw Error('timeout ' + f);
};
async function connect(p) {
  p.ws = new WebSocket(url.replace('http', 'ws') + 'live?platform=web&test=1', {
    headers: { Authorization: 'Bearer ' + p.sessionToken },
  });
  p.send = (action, extra = {}) => p.ws.send(JSON.stringify({ action, ...extra }));
  p.ws.on('message', (data) => {
    const m = JSON.parse(data);
    if (m.error) throw Error(m.error);
    if (m.duel) p.d = m.duel;
  });
  await wait(() => p.ws.readyState === 1);
  p.send('lang');
}
async function live() {
  for (const p of players) await connect(p);
  const heartbeat = setInterval(
    () =>
      players.forEach((p) => {
        if (p.ws.readyState === 1) p.send('ping');
      }),
    12000,
  );
  for (const n of [0, -1, 2, 3, 4]) {
    const ps = players.slice(0, n > 0 ? n : 2),
      host = ps[0];
    await delay(500);
    ps.forEach((p) => (p.d = null));
    if (n > 0) {
      host.send('join', { private: true });
      await wait(() => host.d?.code);
      for (const p of ps.slice(1)) p.send('join', { code: host.d.code });
      await wait(() => ps.every((p) => p.d?.lobby?.length === n));
      ps.forEach((p) => p.send('ready'));
    } else ps.forEach((p) => p.send('join', { again: n === -1 }));
    await wait(() => ps.every((p) => p.d?.phase === 'ready'));
    const match = host.d.match;
    assert(ps.every((p) => p.d.match === match));
    if (n === 3) {
      host.ws.close();
      await delay(300);
      await connect(host);
    }
    if (n === -1) {
      host.send('leave', { match });
      await wait(() => host.d?.phase === 'done');
      continue;
    }
    for (let round = 1; round <= 10; round++) {
      await wait(() => ps.every((p) => p.d?.phase === 'play' && p.d.round === round));
      for (const p of ps)
        for (let retry = 0; retry < 2; retry++) p.send('answer', { match, round, choice: 1 });
    }
    await wait(() => ps.every((p) => p.d.phase === 'done'));
    console.log(n, match, 'done');
  }
  clearInterval(heartbeat);
  players.forEach((p) => p.ws.close());
}
await Promise.all([daily(), live()]);
