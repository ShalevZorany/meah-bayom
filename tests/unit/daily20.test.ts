import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gameRoutes } from '../../worker/routes/game';
import { leaderboardRoutes } from '../../worker/routes/leaderboard';
import { ensureDailyGame } from '../../worker/dailyService';
import { sha256Hex } from '../../worker/security';
import type { Env } from '../../worker/types';

let db: DatabaseSync;
const token = 'test-daily-20-session';
const day = '2026-12-27';
const ids = Array.from({length:20}, (_,i)=>'q'+i);

// Execute the actual D1 SQL and migrations with a controlled Israel clock.
function prepare(sql: string) {
  const stmt = db.prepare(sql);
  let values: SQLInputValue[] = [];
  return {
    bind(...params: SQLInputValue[]) { values=params; return this; },
    first: () => stmt.get(...values),
    run: () => stmt.run(...values),
    all: () => ({results:stmt.all(...values), meta:db.prepare('SELECT changes() AS changes').get()}),
  };
}
const env = {DB:{prepare, batch:(list:ReturnType<typeof prepare>[])=>{
  db.exec('BEGIN');
  try { const results=list.map(q=>q.all()); db.exec('COMMIT'); return results; }
  catch(e) { db.exec('ROLLBACK'); throw e; }
}}} as unknown as Env;
async function call(path:string, body?:object, headers: Record<string, string> = {'X-Daily-Format':'20', 'X-MB-platform':'web','X-MB-consent':'1'}) {
  const api=path.startsWith('leaderboard') || path.startsWith('stats') ? leaderboardRoutes : gameRoutes;
  const res=await api.request('/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...headers},body:JSON.stringify(body)},env);
  expect(res.status,path).toBe(200);
  return res.json() as Promise<any>;
}
const turn=(i:number,hint?:string,date=day)=>call('turn',{gameDate:date,questionOrder:i+1,questionId:ids[i],hint});
const answer=(i:number,selectedIndex=i%4)=>call('answer',{gameDate:day,questionOrder:i+1,questionId:ids[i],selectedIndex});

beforeEach(async()=>{
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date(day+'T21:58:00Z'));
  db=new DatabaseSync(':memory:');
  for(const file of readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort()){
    if(file.startsWith('0010')) {
      db.exec(`INSERT INTO users(id,nickname,nickname_normalized,avatar_id,recovery_hash,recovery_salt) VALUES('p','Player','player','owl','x','x');
        INSERT INTO daily_scores(user_id,game_date,answered_count,score) VALUES('p','2026-12-26',100,900),('p','2026-12-27',44,400);
        INSERT INTO daily_games(game_date,question_ids_json) VALUES('2026-12-27','["legacy"]');`);
      db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'p','2099-01-01')").run(await sha256Hex(token));
    }
    db.exec(readFileSync('migrations/'+file,'utf8'));
  }
  for(const [i,id] of ids.entries()) db.prepare(`INSERT INTO questions(id,category_id,difficulty,prompt,options_json,correct_index,explanation,source_name,content_hash)
    VALUES(?,'general','easy','prompt','["a","b","c","d"]',?,'why','source',?)`).run(id,i%4,id);
  for(const date of [day,'2026-12-28']) db.prepare('INSERT INTO daily_games(game_date,question_ids_json) VALUES(?,?)').run(date,JSON.stringify(ids));
});
afterEach(()=>{db.close();vi.useRealTimers()});

it.each([0,2])('scores a full day with %i 50:50 hints and isolates legacy scores',async hints=>{
  expect((await call('today')).progress).toMatchObject({answeredCount:0,dayStreak:2});
  for(let i=0;i<20;i++){
    expect((await turn(i)).hintsLeft).toBe(Math.max(0, 2 - Math.min(i, hints)));
    if(i<hints){
      const state=await turn(i,'half');
      expect(state.visible).toHaveLength(2);
      expect(new Set(state.visible).size).toBe(2);
      expect(state.visible).toContain(i%4);
      expect(await turn(i,'half')).toMatchObject({applied:false,visible:state.visible,hintsLeft:1-i});
    }
    if(hints && i===2)expect(await turn(i,'half')).toMatchObject({applied:false,hintsLeft:0,hint:null});
    expect((await answer(i)).pointsEarned).toBe(i<hints?3:5);
    const snapshot=await call('today');
    expect(snapshot.progress.score).toBe((i+1)*5-2*Math.min(i+1,hints));
    expect(snapshot.questions.filter((q:any)=>q.hint)).toHaveLength(Math.min(i+1,hints));
  }
  const score=hints?96:100;
  expect((await call('stats/me'))).toMatchObject({totalAnswered:20,totalCorrect:20,currentDayStreak:2,bestDailyScore:score,totalDaysPlayed:1});
  for(const period of ['daily','weekly','monthly'])expect((await call('leaderboard?period='+period)).entries).toMatchObject([{score,nickname:'Player',answeredCount:20}]);
  expect(db.prepare("SELECT count(*) n FROM mb_events WHERE event='question_answered'").get()?.n).toBe(20);
  expect(db.prepare("SELECT count(*) n FROM mb_events WHERE event='game_completed'").get()?.n).toBe(1);
});
it('keeps authorized game scoring and hints while declining analytics', async () => {
  const headers = {'X-Daily-Format':'20', 'X-MB-platform':'web', 'X-MB-consent':'0'};
  const body = {gameDate:day,questionOrder:1,questionId:ids[0]};
  expect(await call('turn',{...body,hint:'half'},headers)).toMatchObject({applied:true,hintsLeft:1});
  expect(await call('answer',{...body,selectedIndex:0},headers)).toMatchObject({pointsEarned:3});
  expect((await call('today',undefined,headers)).progress).toMatchObject({answeredCount:1,score:3});
  expect(db.prepare('SELECT count(*) n FROM mb_events').get()?.n).toBe(0);
});
it('never times out after 30s, rejects extra-time hint, and resets hints at midnight',async()=>{
  await turn(0);
  // Reject 'time' hint
  const timeRes = await gameRoutes.request('/turn', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'X-Daily-Format': '20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0], hint: 'time' }),
  }, env);
  expect(timeRes.status).toBe(409);

  // Waiting 90 seconds (past old 30s limit, before midnight) must NOT time out
  vi.setSystemTime(Date.now()+90000);
  expect(await answer(0, 0)).toMatchObject({timedOut:false,pointsEarned:5});

  await turn(1);
  expect(await answer(1,0)).toMatchObject({timedOut:false,pointsEarned:0});
  vi.setSystemTime(new Date(day+'T22:00:00Z'));
  expect((await call('today')).progress).toMatchObject({gameDate:'2026-12-28',score:0,answeredCount:0,dayStreak:2});
  expect(await turn(0,undefined,'2026-12-28')).toMatchObject({hintsLeft:2,hint:null});
});

it('keeps legacy App Store iOS 2.1.4 clients working on legacy tables without mixing leaderboards', async () => {
  const legacyIds = Array.from({length:100}, (_, i) => 'lq' + i);
  for (const [i, id] of legacyIds.entries()) {
    db.prepare(`INSERT INTO questions(id,category_id,difficulty,prompt,options_json,correct_index,explanation,source_name,content_hash)
      VALUES(?,'general','easy','legacy','["a","b","c","d"]',?,'why','source',?)`).run(id, i % 4, id);
  }
  db.prepare('INSERT OR REPLACE INTO legacy_daily_games(game_date,question_ids_json) VALUES(?,?)').run(day, JSON.stringify(legacyIds));
  const legacyHeaders = {'X-MB-platform':'ios','X-MB-version':'2.1.4.7'};
  const todayLegacy = await call('today', undefined, legacyHeaders);
  expect(todayLegacy.questions).toHaveLength(100);
  expect(todayLegacy.progress.score).toBe(400);
  const ansLegacy = await call('answer', {gameDate: day, questionOrder: 1, questionId: legacyIds[0], selectedIndex: 0}, legacyHeaders);
  expect(ansLegacy.pointsEarned).toBe(10);
  expect((await call('leaderboard?period=daily', undefined, legacyHeaders)).entries[0].score).toBe(10);
  // Daily20 leaderboard stays strictly isolated from legacy scores
  expect((await call('leaderboard?period=daily')).entries).toHaveLength(0);
  // iOS 2.2.0+ automatically receives daily20 without needing X-Daily-Format
  const ios22 = await call('today', undefined, {'X-MB-platform':'ios','X-MB-version':'2.2.0.12'});
  expect(ios22.questions).toHaveLength(20);
  expect(ios22.progress.dayStreak).toBe(2);
  // Verify daily20 does not collide with legacy answers/scores
  await call('turn', {gameDate: day, questionOrder: 1, questionId: ids[0]}, {'X-MB-platform':'ios','X-MB-version':'2.2.0.12'});
  const ansV2 = await call('answer', {gameDate: day, questionOrder: 1, questionId: ids[0], selectedIndex: 0}, {'X-MB-platform':'ios','X-MB-version':'2.2.0.12'});
  expect(ansV2.pointsEarned).toBe(5);
  expect((await call('leaderboard?period=daily')).entries[0].score).toBe(5);
  expect((await call('leaderboard?period=daily', undefined, legacyHeaders)).entries[0].score).toBe(10);
});

it('supports guest play, hides excluded test profiles from leaderboards, and gates daily percentile', async () => {
  // Guest hint and guest check work without auth token and do not persist scores
  const gh = await gameRoutes.request('/guest-hint', {
    method: 'POST', headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0] }),
  }, env);
  expect(gh.status).toBe(200);
  const ghBody = await gh.json() as { visible: number[] };
  expect(ghBody.visible).toHaveLength(2);
  expect(ghBody.visible).toContain(0);

  const gc = await gameRoutes.request('/guest-check', {
    method: 'POST', headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0], selectedIndex: 0, hint: 'half' }),
  }, env);
  expect(gc.status).toBe(200);
  expect(await gc.json()).toMatchObject({ isCorrect: true, pointsEarned: 3 });

  // Fewer than 5 finished players -> percentile is null
  const pctLow = await call(`percentile?score=80&date=${day}`);
  expect(pctLow.percentile).toBeNull();

  // Seed 6 finished real players and 1 excluded test player
  for (let i = 0; i < 6; i++) {
    db.prepare(`INSERT INTO users(id,nickname,nickname_normalized,avatar_id,recovery_hash,recovery_salt) VALUES(?,?,?,'owl','x','x')`)
      .run('u' + i, 'User' + i, 'user' + i);
    db.prepare(`INSERT INTO daily_scores(user_id,game_date,answered_count,correct_count,score) VALUES(?,?,20,?,?)`)
      .run('u' + i, day, i + 10, (i + 1) * 15);
  }
  db.prepare(`INSERT INTO users(id,nickname,nickname_normalized,avatar_id,recovery_hash,recovery_salt) VALUES('tester','QA','qa','owl','x','x')`).run();
  db.prepare(`INSERT INTO daily_scores(user_id,game_date,answered_count,correct_count,score) VALUES('tester',?,20,20,100)`).run(day);
  db.prepare(`INSERT INTO leaderboard_excluded(user_id) VALUES('tester')`).run();
  // Analytics-only exclusion (mb_excluded) must NOT hide an owner/player from the public leaderboard.
  db.prepare(`INSERT INTO mb_excluded(user_id) VALUES('u0')`).run();

  const lb = await call('leaderboard?period=daily');
  expect(lb.entries.some((e: any) => e.userId === 'tester')).toBe(false);
  expect(lb.entries.some((e: any) => e.userId === 'u0')).toBe(true);
  expect(lb.entries).toHaveLength(6);

  // Score 65 beats 4 of 6 real players (15,30,45,60) -> 67%
  const pctOk = await call(`percentile?score=65&date=${day}`);
  expect(pctOk.percentile).toMatchObject({ totalPlayers: 6, beatenPercent: 67 });
});

it('returns longestDayStreak and claims guest game answers authoritatively on the server', async () => {
  const today = await call('today');
  expect(today.progress.dayStreak).toBe(2);
  expect(today.progress.longestDayStreak).toBeGreaterThanOrEqual(2);

  // Create a brand new user claiming 3 guest answers (2 right: 1 without hint=5, 1 with hint=3, 1 wrong=0 -> 8 pts)
  const newToken = 'guest-claim-token';
  db.prepare(`INSERT INTO users(id,nickname,nickname_normalized,avatar_id,recovery_hash,recovery_salt) VALUES('g1','GuestSaved','guestsaved','owl','x','x')`).run();
  db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'g1','2099-01-01')").run(await sha256Hex(newToken));

  const res = await gameRoutes.request('/claim-guest', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + newToken, 'X-Daily-Format': '20', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      gameDate: day,
      answers: [
        { questionOrder: 1, questionId: ids[0], selectedIndex: 0 },
        { questionOrder: 2, questionId: ids[1], selectedIndex: 1, hint: 'half' },
        { questionOrder: 3, questionId: ids[2], selectedIndex: 0 },
      ],
    }),
  }, env);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, saved: 3, score: 8 });

  const claimed = await gameRoutes.request('/today', {
    headers: { Authorization: 'Bearer ' + newToken, 'X-Daily-Format': '20' },
  }, env);
  const claimedBody = await claimed.json() as any;
  expect(claimedBody.progress).toMatchObject({ answeredCount: 3, correctCount: 2, score: 8, dayStreak: 1, longestDayStreak: 1 });
});

it('enforces guest 50:50 hint quota and 3-point scoring via signed HttpOnly cookie even if client omits hint', async () => {
  // 1st hint on Q1 -> returns signed cookie and hintsLeft: 1
  const h1 = await gameRoutes.request('/guest-hint', {
    method: 'POST',
    headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0] }),
  }, env);
  expect(h1.status).toBe(200);
  const cookie1 = h1.headers.get('set-cookie')?.split(';')[0] ?? '';
  expect(cookie1).toMatch(/^mb_guest_hints=/);
  const h1Body = await h1.json() as { visible: number[]; hintsLeft: number; applied: boolean };
  expect(h1Body.hintsLeft).toBe(1);
  expect(h1Body.applied).toBe(true);

  // Re-requesting hint on Q1 is idempotent and returns identical visible choices
  const h1Repeat = await gameRoutes.request('/guest-hint', {
    method: 'POST',
    headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json', Cookie: cookie1 },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0] }),
  }, env);
  expect(h1Repeat.status).toBe(200);
  expect(await h1Repeat.json()).toEqual({ visible: h1Body.visible, hintsLeft: 1, applied: false });

  // Answering Q1 WITHOUT sending hint in body STILL awards 3 pts because server cookie remembers the hint!
  const check1 = await gameRoutes.request('/guest-check', {
    method: 'POST',
    headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json', Cookie: cookie1 },
    body: JSON.stringify({ gameDate: day, questionOrder: 1, questionId: ids[0], selectedIndex: 0 }),
  }, env);
  expect(check1.status).toBe(200);
  expect(await check1.json()).toMatchObject({ isCorrect: true, hint: 'half', pointsEarned: 3 });

  // 2nd hint on Q2 -> hintsLeft: 0
  const h2 = await gameRoutes.request('/guest-hint', {
    method: 'POST',
    headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json', Cookie: cookie1 },
    body: JSON.stringify({ gameDate: day, questionOrder: 2, questionId: ids[1] }),
  }, env);
  expect(h2.status).toBe(200);
  const cookie2 = h2.headers.get('set-cookie')?.split(';')[0] ?? '';
  expect((await h2.json() as any).hintsLeft).toBe(0);

  // 3rd hint on Q3 -> rejected with 409 NO_HINTS_LEFT
  const h3 = await gameRoutes.request('/guest-hint', {
    method: 'POST',
    headers: { 'X-Daily-Format': '20', 'Content-Type': 'application/json', Cookie: cookie2 },
    body: JSON.stringify({ gameDate: day, questionOrder: 3, questionId: ids[2] }),
  }, env);
  expect(h3.status).toBe(409);
  expect((await h3.json() as any).code).toBe('NO_HINTS_LEFT');

  // Claiming guest answers with cookie enforces 3 pts on hinted Q1 even when client omits hint
  const claimTok = 'guest-cookie-claim-token';
  db.prepare(`INSERT INTO users(id,nickname,nickname_normalized,avatar_id,recovery_hash,recovery_salt) VALUES('gc2','GuestCookie','guestcookie','owl','x','x')`).run();
  db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'gc2','2099-01-01')").run(await sha256Hex(claimTok));
  const claimRes = await gameRoutes.request('/claim-guest', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + claimTok, 'X-Daily-Format': '20', 'Content-Type': 'application/json', Cookie: cookie2 },
    body: JSON.stringify({
      gameDate: day,
      answers: [
        { questionOrder: 1, questionId: ids[0], selectedIndex: 0 },
        { questionOrder: 2, questionId: ids[1], selectedIndex: 1 },
      ],
    }),
  }, env);
  expect(claimRes.status).toBe(200);
  expect(await claimRes.json()).toMatchObject({ ok: true, saved: 2, score: 6 });
});

it('ensureDailyGame prefers verified questions with complete English translations', async () => {
  // Insert 25 translated verified questions across 10 categories alongside the 20 untranslated ones
  const cats = ['general', 'science', 'health', 'geography', 'tech', 'cinema', 'music', 'sports', 'history', 'politics'];
  for (let i = 0; i < 25; i++) {
    const diff = i < 8 ? 'easy' : i < 18 ? 'medium' : 'hard';
    db.prepare(`INSERT INTO questions(id,category_id,difficulty,prompt,options_json,prompt_en,options_en_json,correct_index,explanation,source_name,verification_status,content_hash)
      VALUES(?,?,?,?,?,?,?,?,?,?,'verified',?)`)
      .run(
        `en_${i}`,
        cats[i % cats.length],
        diff,
        `שאלה בעברית ${i}`,
        '["אפשרות א","אפשרות ב","אפשרות ג","אפשרות ד"]',
        `English question ${i}`,
        '["Option A","Option B","Option C","Option D"]',
        i % 4,
        'הסבר',
        'מקור',
        `hash_en_${i}`
      );
  }
  const chosen = await ensureDailyGame(env.DB, '2026-12-30');
  expect(chosen).toHaveLength(20);
  expect(chosen.every((id) => id.startsWith('en_'))).toBe(true);
});
