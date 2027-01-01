import { DurableObject } from 'cloudflare:workers';
import { compare, points, ROUND_MS, type Duel, type Player } from '../shared/duel';
import { getIsraelDateString, getIsraelMonthStart, getIsraelWeekStart } from '../shared/israelTime';
import { initializeStandings, recordScore, standings } from './standings';
import {
  DUEL_QUESTION_COUNT,
  initDuelHistoryTable,
  loadRecentQuestionIds,
  recordRecentQuestionIds,
  selectDuelQuestions,
  type DuelQuestionRow,
} from './duelQuestions';
import type { Env } from './types';

import { fact, insertFact, type Tags } from './measurement';
type Identity = { id: string; name: string; avatar: string };
type Seat = Identity & Player & { choice?: number; elapsed?: number; lost?: number };
type Question = Omit<DuelQuestionRow, 'id'> & { id?: string };
type Game = {
  id: string;
  phase: 'ready' | 'play' | 'review';
  until: number;
  round: number;
  seats: Seat[];
  questions: Question[];
  mode?: string;
  previous?: string;
  tags?: Record<string, Tags | undefined>;
  ranked: boolean;
};
type LobbyMember = Identity & { ready: boolean };
type Lobby = {
  metricId?: string;
  code: string;
  host: string;
  until: number;
  isPublic?: boolean;
  members: LobbyMember[];
};
type Client = Identity & {
  tags?: Tags;
  previousMode?: string;
  en?: boolean;
  wait?: string;
  last?: number;
  tableAt?: number;
  seen?: number;
  rematch?: string;
};

const MIN_ROOM_PLAYERS = 2;
const MAX_ROOM_PLAYERS = 4;
const LOBBY_TTL_MS = 20 * 60000;

const client = (ws: WebSocket): Client => ws.deserializeAttachment();
function send(ws: WebSocket, data: unknown) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}

export class Arena extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS pending_metrics(id TEXT PRIMARY KEY,payload TEXT)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,a TEXT UNIQUE,b TEXT UNIQUE,due INTEGER,data TEXT)',
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY,due INTEGER,data TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS match_players(player_id TEXT PRIMARY KEY,match_id TEXT)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS lobbies(code TEXT PRIMARY KEY,host TEXT,until INTEGER,data TEXT)',
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS ranks(id TEXT PRIMARY KEY,name TEXT,games INTEGER,wins INTEGER,rating INTEGER)',
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS history(id TEXT,day TEXT,opponent TEXT,score INTEGER,other INTEGER,outcome INTEGER,ranked INTEGER)',
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,id TEXT,until INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS arena_meta(key TEXT PRIMARY KEY, value TEXT)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_day ON history(day)');
    initDuelHistoryTable(this.sql);
    this.ctx.storage.transactionSync(() => {
      initializeStandings(this.sql);
      const epoch = this.sql.exec("SELECT value FROM arena_meta WHERE key='reset_epoch'").toArray()[0]?.value;
      if (epoch !== '2026-12-28-v2') {
        this.wipeAllState();
        this.sql.exec("INSERT OR REPLACE INTO arena_meta(key, value) VALUES('reset_epoch', '2026-12-28-v2')");
      }
    });
  }

  private wipeAllState() {
    this.sql.exec('DELETE FROM ranked_daily');
    this.sql.exec('DELETE FROM ranks');
    this.sql.exec('DELETE FROM history');
    this.sql.exec('DELETE FROM games');
    this.sql.exec('DELETE FROM matches');
    this.sql.exec('DELETE FROM match_players');
    this.sql.exec('DELETE FROM lobbies');
    this.sql.exec('DELETE FROM rooms');
    this.sql.exec('DELETE FROM player_recent_questions');
  }

  private sockets(id?: string) {
    return this.ctx.getWebSockets(id).filter((w) => w.readyState === 1);
  }

  private count() {
    const all = this.sockets().filter((w) => (client(w).seen ?? 0) > Date.now() - 45000);
    const online = new Set(all.map((w) => client(w).id)).size;
    for (const w of all) send(w, { online });
  }

  private current(id: string): Game | undefined {
    const link = this.sql
      .exec('SELECT m.data FROM match_players p JOIN matches m ON m.id=p.match_id WHERE p.player_id=?', id)
      .toArray()[0];
    if (link) return JSON.parse(String(link.data));
    const legacy = this.sql.exec('SELECT data FROM games WHERE a=? OR b=?', id, id).toArray()[0];
    if (legacy) return JSON.parse(String(legacy.data));
  }

  private lobbyByCode(code: string): Lobby | undefined {
    const row = this.sql
      .exec('SELECT data FROM lobbies WHERE code=? AND until>?', code, Date.now())
      .toArray()[0];
    if (row) return JSON.parse(String(row.data));
  }

  private lobbyByPlayer(id: string): Lobby | undefined {
    this.sql.exec('DELETE FROM lobbies WHERE until<=?', Date.now());
    const rows = this.sql.exec('SELECT data FROM lobbies').toArray();
    for (const row of rows) {
      const lobby: Lobby = JSON.parse(String(row.data));
      if (lobby.members.some((m) => m.id === id)) return lobby;
    }
  }

  private openPublicLobby(): Lobby | undefined {
    this.sql.exec('DELETE FROM lobbies WHERE until<=?', Date.now());
    const rows = this.sql.exec('SELECT data FROM lobbies').toArray();
    let best: Lobby | undefined;
    for (const row of rows) {
      const lobby: Lobby = JSON.parse(String(row.data));
      if (!lobby.isPublic || lobby.members.length >= MAX_ROOM_PLAYERS) continue;
      if (!best || lobby.members.length > best.members.length) {
        best = lobby;
      }
    }
    return best;
  }

  private saveLobby(lobby: Lobby) {
    this.sql.exec(
      'INSERT OR REPLACE INTO lobbies VALUES(?,?,?,?)',
      lobby.code,
      lobby.host,
      lobby.until,
      JSON.stringify(lobby),
    );
    this.broadcastLobby(lobby);
  }

  private broadcastLobby(lobby: Lobby) {
    const membersPayload: Player[] = lobby.members.map((m) => ({
      name: m.name,
      avatar: m.avatar,
      score: 0,
      hits: 0,
      time: 0,
      answered: false,
      ready: m.ready,
      isHost: m.id === lobby.host,
    }));
    for (const m of lobby.members) {
      const d: Duel = {
        phase: 'waiting',
        code: lobby.code,
        publicLobby: lobby.isPublic ? true : undefined,
        ranked: !!lobby.isPublic,
        lobby: membersPayload,
        minPlayers: MIN_ROOM_PLAYERS,
        maxPlayers: MAX_ROOM_PLAYERS,
        selfReady: m.ready,
      };
      for (const w of this.sockets(m.id)) {
        send(w, { duel: d });
      }
    }
  }

  // Persist in the same SQLite transaction as the match. D1 retries are idempotent.
  private enqueue(row: ReturnType<typeof fact>) {
    if (!row.allowed) return;
    this.sql.exec('INSERT OR IGNORE INTO pending_metrics VALUES(?,?)', row[0], JSON.stringify(row));
  }

  private async flush() {
    const rows = this.sql.exec('SELECT id,payload FROM pending_metrics LIMIT 40').toArray();
    if (!rows.length) return;
    try {
      await this.env.DB.batch(
        rows.map((r) => this.env.DB.prepare(insertFact).bind(...JSON.parse(String(r.payload)))),
      );
      this.ctx.storage.transactionSync(() => {
        for (const r of rows) this.sql.exec('DELETE FROM pending_metrics WHERE id=?', r.id);
      });
    } catch {
      console.error('arena_metric_retry');
    }
    this.schedule();
  }

  private schedule() {
    const dueA = this.sql.exec('SELECT min(due) AS due FROM matches').one().due;
    const dueB = this.sql.exec('SELECT min(due) AS due FROM games').one().due;
    const candidates = [dueA, dueB].filter((v): v is number => typeof v === 'number');
    if (this.sql.exec('SELECT 1 FROM pending_metrics LIMIT 1').toArray().length)
      candidates.push(Date.now() + 5000);
    if (candidates.length) void this.ctx.storage.setAlarm(Math.min(...candidates));
  }

  private save(g: Game) {
    const due = Math.min(g.until, ...g.seats.filter((s) => !s.left).map((s) => s.lost ?? Infinity));
    this.ctx.storage.transactionSync(() => {
      if (
        g.mode &&
        g.phase === 'ready' &&
        !this.sql.exec('SELECT id FROM matches WHERE id=?', g.id).toArray().length
      ) {
        for (const s of g.seats) {
          this.enqueue(
            fact(g.id + ':' + s.id, 'game_start', g.mode!, g.id, s.id, g.tags?.[s.id], g.seats.length),
          );
          if (g.previous)
            this.enqueue(fact(g.id + ':again:' + s.id, 'rematch', g.mode!, g.id, s.id, g.tags?.[s.id]));
        }
      }
      this.sql.exec('DELETE FROM games WHERE id=?', g.id);
      this.sql.exec('INSERT OR REPLACE INTO matches VALUES(?,?,?)', g.id, due, JSON.stringify(g));
      for (const s of g.seats) {
        this.sql.exec('INSERT OR REPLACE INTO match_players VALUES(?,?)', s.id, g.id);
      }
    });
    this.schedule();
    this.broadcast(g);
  }

  private placements(seats: Seat[]) {
    const ordered = [...seats].sort((a, b) => compare(b, a));
    const placeMap = new Map<string, number>();
    ordered.forEach((s, idx) => {
      if (idx > 0 && compare(s, ordered[idx - 1]) === 0) {
        placeMap.set(s.id, placeMap.get(ordered[idx - 1].id)!);
      } else {
        placeMap.set(s.id, idx + 1);
      }
    });
    const firstPlaceCount = [...placeMap.values()].filter((p) => p === 1).length;
    return { ordered, placeMap, firstPlaceCount };
  }

  private broadcast(g: Game, finished = false, quit = false) {
    const q = g.questions[g.round];
    const { placeMap, firstPlaceCount } = this.placements(g.seats);

    for (const s of g.seats) {
      const myPlace = placeMap.get(s.id) ?? g.seats.length;
      const myOutcome = myPlace === 1 ? (firstPlaceCount > 1 ? 0 : 1) : -1;
      const others = g.seats.filter((o) => o.id !== s.id).sort((a, b) => compare(b, a));
      const viewSeats = [s, ...others];

      for (const w of this.sockets(s.id)) {
        const en = client(w).en;
        const d: Duel = {
          phase: finished ? 'done' : g.phase,
          match: g.id,
          round: g.round + 1,
          remaining: Math.max(0, g.until - Date.now()),
          mode: g.mode,
          ranked: g.ranked,
          minPlayers: MIN_ROOM_PLAYERS,
          maxPlayers: MAX_ROOM_PLAYERS,
          players: viewSeats.map((p) => ({
            name: p.name,
            avatar: p.avatar,
            score: p.score,
            hits: p.hits,
            time: p.time,
            answered: p.choice !== undefined,
            choice: g.phase === 'review' && !p.left ? p.choice : undefined,
            gain: p.gain,
            left: p.left,
            place: finished ? placeMap.get(p.id) : undefined,
          })),
        };
        if (finished) {
          d.outcome = myOutcome;
          d.place = myPlace;
          d.quit = quit;
          w.serializeAttachment({ ...client(w), rematch: g.id, previousMode: g.mode });
        } else if (g.phase !== 'ready') {
          const useEn = Boolean(en && q.prompt_en && q.options_en_json);
          d.prompt = useEn ? q.prompt_en! : q.prompt;
          d.options = JSON.parse(useEn ? q.options_en_json! : q.options_json);
          d.selected = s.choice;
          if (g.phase === 'review') d.correct = q.correct_index;
        }
        send(w, { duel: d });
      }
    }
  }

  private finish(g: Game, quit = false) {
    const { placeMap, firstPlaceCount } = this.placements(g.seats);
    this.ctx.storage.transactionSync(() => {
      for (const s of g.seats)
        this.enqueue(
          fact(
            g.id + ':end:' + s.id,
            quit || s.left ? 'game_abandoned' : 'game_completed',
            g.mode ?? 'unknown',
            g.id,
            s.id,
            g.tags?.[s.id],
            g.round + 1,
          ),
        );
      this.sql.exec('DELETE FROM matches WHERE id=?', g.id);
      this.sql.exec('DELETE FROM match_players WHERE match_id=?', g.id);
      this.sql.exec('DELETE FROM games WHERE id=?', g.id);

      const activeAny = g.seats.some((s) => !s.lost && !s.left);
      if (!activeAny) return;

      // Private games and rematches never contribute to standings.
      if (!g.ranked || g.seats.length < 2) return;
      const day = getIsraelDateString();
      for (const seat of g.seats) {
        const won = placeMap.get(seat.id) === 1 && firstPlaceCount === 1;
        recordScore(this.sql, day, seat, won);
      }
    });
    this.broadcast(g, true, quit);
    this.schedule();
  }

  private advance(g: Game) {
    const now = Date.now();
    let someoneDropped = false;
    for (const s of g.seats) {
      if (!s.left && s.lost && s.lost <= now) {
        s.left = true;
        delete s.lost;
        someoneDropped = true;
      }
    }
    const active = g.seats.filter((s) => !s.left);
    if (active.length < 2) return this.finish(g, someoneDropped || active.length < g.seats.length);

    if (g.phase === 'play' && (now >= g.until || active.every((s) => s.choice !== undefined))) {
      for (const s of g.seats) {
        if (!s.left && s.choice === undefined) this.answerFact(g, s);
        const correct = !s.left && s.choice === g.questions[g.round].correct_index;
        s.gain = points(s.elapsed ?? -1, correct);
        if (s.gain) {
          s.score += s.gain;
          s.hits++;
          s.time += s.elapsed!;
        }
      }
      g.phase = 'review';
      g.until = now + 3500;
    } else if (now >= g.until) {
      if (g.phase === 'review' && ++g.round === 10) {
        g.round = 9;
        return this.finish(g);
      }
      for (const s of g.seats) {
        delete s.choice;
        delete s.elapsed;
        delete s.gain;
      }
      g.phase = 'play';
      g.until = now + ROUND_MS;
    }
    this.save(g);
  }

  private answerFact(g: Game, s: Seat) {
    this.enqueue(
      fact(
        g.id + ':q:' + s.id + ':' + g.round,
        'question_answered',
        g.mode ?? 'unknown',
        g.id,
        s.id,
        g.tags?.[s.id],
        g.round + 1,
        s.choice === undefined ? null : Number(s.choice === g.questions[g.round].correct_index),
      ),
    );
  }

  private async startMatch(seats: Identity[], ranked: boolean, previous?: string, previousMode?: string) {
    await this.ctx.blockConcurrencyWhile(async () => {
      try {
        const needsEnglish = seats.some((s) => this.sockets(s.id).some((w) => client(w).en === true));
        const seatIds = seats.map((s) => s.id);
        const recentIds = loadRecentQuestionIds(this.sql, seatIds);
        const results = await selectDuelQuestions(
          this.env.DB,
          getIsraelDateString(),
          needsEnglish,
          recentIds,
        );
        if (results.length !== DUEL_QUESTION_COUNT) throw Error('pool');
        this.save({
          id: crypto.randomUUID(),
          ranked,
          previous,
          mode: previous ? (previousMode ?? 'unknown') : ranked ? 'random' : 'private',
          tags: Object.fromEntries(seats.map((s) => [s.id, this.sockets(s.id).map(client)[0]?.tags])),
          phase: 'ready',
          round: 0,
          until: Date.now() + 3000,
          questions: results,
          seats: seats.map(({ id, name, avatar }) => ({
            id,
            name,
            avatar,
            score: 0,
            hits: 0,
            time: 0,
            answered: false,
          })),
        });
        recordRecentQuestionIds(
          this.sql,
          seatIds,
          results.map((q) => q.id),
        );
      } catch {
        for (const s of seats) {
          for (const x of this.sockets(s.id)) send(x, { error: 'pool', duel: null });
        }
      }
    });
  }

  async alarm() {
    this.ctx.waitUntil(this.flush());
    const now = Date.now();
    for (const row of this.sql.exec('SELECT data FROM matches WHERE due<=?', now).toArray()) {
      this.advance(JSON.parse(String(row.data)));
    }
    for (const row of this.sql.exec('SELECT data FROM games WHERE due<=?', now).toArray()) {
      this.advance(JSON.parse(String(row.data)));
    }
    this.schedule();
  }

  async fetch(req: Request) {
    const url = new URL(req.url);
    if (url.pathname === '/reset' && req.method === 'POST') {
      this.ctx.storage.transactionSync(() => this.wipeAllState());
      for (const w of this.sockets()) {
        send(w, { duel: null, ranks: [] });
      }
      return Response.json({ ok: true });
    }
    const p = url.searchParams,
      id = p.get('id')!;
    const [browser, w] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(w, [id]);
    w.serializeAttachment({
      id,
      tags: JSON.parse(p.get('tags') || 'null'),
      name: p.get('name'),
      avatar: p.get('avatar'),
    });
    const g = this.current(id);
    if (g) {
      if (g.tags && JSON.parse(p.get('tags') || 'null')) g.tags[id] = JSON.parse(p.get('tags') || 'null');
      const seat = g.seats.find((s) => s.id === id);
      if (seat && !seat.left) {
        delete seat.lost;
        this.advance(g);
      }
    }
    return new Response(null, { status: 101, webSocket: browser });
  }

  webSocketClose(w: WebSocket) {
    const { id } = client(w);
    if (!this.sockets(id).some((other) => other !== w)) {
      const g = this.current(id);
      if (g) {
        const seat = g.seats.find((s) => s.id === id);
        if (seat && !seat.left) {
          seat.lost = Date.now() + 15000;
          this.save(g);
        }
      }
    }
    this.count();
  }

  webSocketError(w: WebSocket) {
    this.webSocketClose(w);
  }

  async webSocketMessage(w: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 500) return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m.action !== 'string') return;
    const c = client(w),
      id = c.id;
    if (m.action === 'ping') {
      if (Date.now() - (c.seen ?? 0) < 10000) return;
      c.seen = Date.now();
      w.serializeAttachment(c);
      send(w, {
        online: new Set(
          this.sockets()
            .filter((x) => (client(x).seen ?? 0) > Date.now() - 45000)
            .map((x) => client(x).id),
        ).size,
      });
      return;
    }
    if (m.action === 'lang') {
      if (c.seen) return;
      c.seen = Date.now();
      c.en = m.en === true;
      w.serializeAttachment(c);
      this.count();
      const g = this.current(id);
      if (g) this.broadcast(g);
      return;
    }
    if (!c.seen) return;
    if (m.action === 'analytics_preference') {
      if (c.tags && c.tags.platform !== 'ios' && typeof m.consent === 'boolean') {
        c.tags = { ...c.tags, consent: m.consent, ...(!m.consent ? { visit: null, source: null } : {}) };
        w.serializeAttachment(c);
        const activeGame = this.current(id);
        if (activeGame && activeGame.tags) {
          activeGame.tags[id] = c.tags;
          // Update only the measurement metadata, not the running game's timer or state.
          this.sql.exec('UPDATE matches SET data=? WHERE id=?', JSON.stringify(activeGame), activeGame.id);
          this.sql.exec('UPDATE games SET data=? WHERE id=?', JSON.stringify(activeGame), activeGame.id);
        }
      }
      return;
    }
    if (m.action === 'table') {
      if (Date.now() - (c.tableAt ?? 0) < 100) return;
      c.tableAt = Date.now();
      w.serializeAttachment(c);
      const today = getIsraelDateString();
      const since =
        m.period === 'day'
          ? today
          : m.period === 'week'
            ? getIsraelWeekStart(today)
            : m.period === 'month'
              ? getIsraelMonthStart(today)
              : null;
      send(w, {
        ranks: standings(this.sql, since),
        history: [], // Older web builds access history.length unconditionally.
      });
      return;
    }
    if (!c.name) return send(w, { error: 'auth' });

    const g = this.current(id);
    if (g) {
      if (m.match !== g.id) return;
      const s = g.seats.find((x) => x.id === id);
      if (!s || s.left) return;
      if (m.action === 'leave') {
        s.left = true;
        delete s.lost;
        const active = g.seats.filter((x) => !x.left);
        if (active.length < 2) return this.finish(g, true);
        return this.advance(g);
      }
      const now = Date.now();
      if (
        m.action === 'answer' &&
        g.phase === 'play' &&
        g.round + 1 === m.round &&
        s.choice === undefined &&
        Number.isInteger(m.choice) &&
        m.choice >= 0 &&
        m.choice < 4 &&
        now <= g.until
      ) {
        s.choice = m.choice;
        this.answerFact(g, s);
        s.elapsed = ROUND_MS + now - g.until;
        this.advance(g);
      }
      return;
    }

    if (m.action === 'leave') {
      const lobby = this.lobbyByPlayer(id);
      if (lobby) {
        lobby.members = lobby.members.filter((x) => x.id !== id);
        if (!lobby.members.length) {
          this.sql.exec('DELETE FROM lobbies WHERE code=?', lobby.code);
        } else {
          if (lobby.host === id) lobby.host = lobby.members[0].id;
          lobby.until = Date.now() + LOBBY_TTL_MS;
          this.saveLobby(lobby);
        }
      }
      delete c.wait;
      w.serializeAttachment(c);
      send(w, { duel: null });
      return;
    }

    if (m.action === 'ready') {
      const lobby = this.lobbyByPlayer(id);
      if (!lobby) return send(w, { error: 'code' });
      const member = lobby.members.find((x) => x.id === id);
      if (!member) return;
      member.ready = m.ready === undefined ? !member.ready : Boolean(m.ready);
      member.name = c.name;
      member.avatar = c.avatar;
      lobby.until = Date.now() + LOBBY_TTL_MS;
      if (lobby.members.length >= MIN_ROOM_PLAYERS && lobby.members.every((x) => x.ready)) {
        const seats = lobby.members.map(({ id: mid, name, avatar }) => ({ id: mid, name, avatar }));
        this.sql.exec('DELETE FROM lobbies WHERE code=?', lobby.code);
        for (const s of seats) {
          for (const x of this.sockets(s.id)) {
            const o = client(x);
            delete o.wait;
            x.serializeAttachment(o);
          }
        }
        await this.startMatch(seats, !!lobby.isPublic);
        return;
      }
      this.saveLobby(lobby);
      return;
    }

    if (m.action !== 'join') return;
    if (m.again && !c.rematch) return send(w, { error: 'code' });
    if (Date.now() - (c.last ?? 0) < 300) return send(w, { error: 'busy' });
    c.last = Date.now();
    w.serializeAttachment(c);

    // Private room creation (2-4 players with Ready lobby)
    if (m.private) {
      const existing = this.lobbyByPlayer(id);
      if (existing) {
        existing.members = existing.members.filter((x) => x.id !== id);
        if (!existing.members.length) this.sql.exec('DELETE FROM lobbies WHERE code=?', existing.code);
        else this.saveLobby(existing);
      }
      const code = crypto.randomUUID().slice(0, 8);
      const lobby: Lobby = {
        code,
        metricId: crypto.randomUUID(),
        host: id,
        until: Date.now() + LOBBY_TTL_MS,
        members: [{ id, name: c.name, avatar: c.avatar, ready: false }],
      };
      this.enqueue(fact('room:' + lobby.metricId, 'room_created', 'private', lobby.metricId!, id, c.tags, 1));
      this.schedule();
      c.wait = code;
      w.serializeAttachment(c);
      this.saveLobby(lobby);
      return;
    }

    // Joining or resuming a room (2-4 players)
    if (m.code !== undefined) {
      if (typeof m.code !== 'string' || !/^[0-9a-f]{8}$/.test(m.code)) {
        return send(w, { error: 'code' });
      }
      const lobby = this.lobbyByCode(m.code);
      if (!lobby) return send(w, { error: 'code' });

      const existing = lobby.members.find((x) => x.id === id);
      if (existing) {
        existing.name = c.name;
        existing.avatar = c.avatar;
      } else {
        if (m.resume === true) return send(w, { error: 'code' });
        if (lobby.members.length >= MAX_ROOM_PLAYERS) return send(w, { error: 'full' });
        lobby.metricId ??= crypto.randomUUID();
        this.enqueue(
          fact(
            'join:' + lobby.metricId + ':' + id,
            'room_joined',
            lobby.isPublic ? 'random' : 'private',
            lobby.metricId,
            id,
            c.tags,
            lobby.members.length + 1,
          ),
        );
        this.schedule();
        lobby.members.push({ id, name: c.name, avatar: c.avatar, ready: false });
      }
      lobby.until = Date.now() + LOBBY_TTL_MS;
      c.wait = lobby.code;
      w.serializeAttachment(c);
      this.saveLobby(lobby);
      return;
    }

    // Random ranked matchmaking: open or join a public lobby of up to 4 players where everyone presses Ready
    if (!m.again) {
      const existing = this.lobbyByPlayer(id);
      if (existing) {
        const member = existing.members.find((x) => x.id === id);
        if (member) {
          member.name = c.name;
          member.avatar = c.avatar;
        }
        existing.until = Date.now() + LOBBY_TTL_MS;
        c.wait = existing.code;
        w.serializeAttachment(c);
        this.saveLobby(existing);
        return;
      }
      const open = this.openPublicLobby();
      if (open) {
        open.metricId ??= crypto.randomUUID();
        this.enqueue(
          fact(
            'join:' + open.metricId + ':' + id,
            'room_joined',
            'random',
            open.metricId,
            id,
            c.tags,
            open.members.length + 1,
          ),
        );
        this.schedule();
        open.members.push({ id, name: c.name, avatar: c.avatar, ready: false });
        open.until = Date.now() + LOBBY_TTL_MS;
        c.wait = open.code;
        w.serializeAttachment(c);
        this.saveLobby(open);
        return;
      }
      const code = crypto.randomUUID().slice(0, 8);
      const lobby: Lobby = {
        code,
        metricId: crypto.randomUUID(),
        host: id,
        until: Date.now() + LOBBY_TTL_MS,
        isPublic: true,
        members: [{ id, name: c.name, avatar: c.avatar, ready: false }],
      };
      this.enqueue(fact('room:' + lobby.metricId, 'room_created', 'random', lobby.metricId!, id, c.tags, 1));
      this.schedule();
      c.wait = code;
      w.serializeAttachment(c);
      this.saveLobby(lobby);
      return;
    }

    // 2-player rematch (unchanged)
    if (c.wait) return;
    if (this.sockets(id).some((x) => client(x).wait)) return send(w, { error: 'busy' });
    const key = 'again-' + c.rematch;
    const rival = this.sockets().find(
      (x) => client(x).wait === key && (client(x).seen ?? 0) > Date.now() - 45000 && client(x).id !== id,
    );
    if (!rival) {
      c.wait = key;
      w.serializeAttachment(c);
      return send(w, { duel: { phase: 'waiting' } });
    }
    const other = client(rival);
    delete other.wait;
    rival.serializeAttachment(other);
    await this.startMatch([other, c], false, c.rematch, c.previousMode);
  }
}
