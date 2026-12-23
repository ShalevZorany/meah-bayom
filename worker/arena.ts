import { DurableObject } from 'cloudflare:workers';
import { compare, points, type Duel, type Player } from '../shared/duel';
import { getIsraelDateString, getIsraelMonthStart, getIsraelWeekStart } from '../shared/israelTime';
import type { Env } from './types';

type Identity = { id: string; name: string; avatar: string };
type Seat = Identity & Player & { choice?: number; elapsed?: number; lost?: number };
type Question = {
  prompt: string;
  options_json: string;
  prompt_en: string;
  options_en_json: string;
  correct_index: number;
};
type Game = {
  id: string;
  phase: 'ready' | 'play' | 'review';
  until: number;
  round: number;
  seats: Seat[];
  questions: Question[];
  ranked: boolean;
};
type Client = Identity & {
  en?: boolean;
  wait?: string;
  last?: number;
  tableAt?: number;
  seen?: number;
  rematch?: string;
};
const client = (ws: WebSocket): Client => ws.deserializeAttachment();
function send(ws: WebSocket, data: unknown) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}
export class Arena extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,a TEXT UNIQUE,b TEXT UNIQUE,due INTEGER,data TEXT)',
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS ranks(id TEXT PRIMARY KEY,name TEXT,games INTEGER,wins INTEGER,rating INTEGER)',
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS history(id TEXT,day TEXT,opponent TEXT,score INTEGER,other INTEGER,outcome INTEGER,ranked INTEGER)',
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,id TEXT,until INTEGER)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_day ON history(day)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_player ON history(id)');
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
    const row = this.sql.exec('SELECT data FROM games WHERE a=? OR b=?', id, id).toArray()[0];
    if (row) return JSON.parse(String(row.data));
  }
  private schedule() {
    const due = this.sql.exec('SELECT min(due) AS due FROM games').one().due;
    if (typeof due === 'number') void this.ctx.storage.setAlarm(due);
  }
  private save(g: Game) {
    const due = Math.min(g.until, ...g.seats.map((s) => s.lost ?? Infinity));
    this.sql.exec(
      'INSERT OR REPLACE INTO games VALUES(?,?,?,?,?)',
      g.id,
      g.seats[0].id,
      g.seats[1].id,
      due,
      JSON.stringify(g),
    );
    this.schedule();
    this.broadcast(g);
  }
  private broadcast(g: Game, result?: number, quit = false) {
    const q = g.questions[g.round];
    for (const [i, s] of g.seats.entries())
      for (const w of this.sockets(s.id)) {
        const en = client(w).en;
        const d: Duel = {
          phase: result === undefined ? g.phase : 'done',
          match: g.id,
          round: g.round + 1,
          remaining: Math.max(0, g.until - Date.now()),
          ranked: g.ranked,
          players: [s, g.seats[1 - i]].map(({ name, avatar, score, hits, time, choice, gain }) => ({
            name,
            avatar,
            score,
            hits,
            time,
            answered: choice !== undefined,
            gain,
          })),
        };
        if (result !== undefined) {
          d.outcome = i ? -result : result;
          d.quit = quit;
          w.serializeAttachment({ ...client(w), rematch: g.id });
        } else if (g.phase !== 'ready') {
          d.prompt = en ? q.prompt_en : q.prompt;
          d.options = JSON.parse(en ? q.options_en_json : q.options_json);
          d.selected = s.choice;
          if (g.phase === 'review') d.correct = q.correct_index;
        }
        send(w, { duel: d });
      }
  }
  private finish(g: Game, quitter?: number) {
    const [a, b] = g.seats;
    const result = quitter === undefined ? Math.sign(compare(a, b)) : quitter === 0 ? -1 : 1;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM games WHERE id=?', g.id);
      if (g.seats.every((s) => s.lost)) return;
      const ratings = g.seats.map((s) =>
        Number(this.sql.exec('SELECT rating FROM ranks WHERE id=?', s.id).toArray()[0]?.rating ?? 1000),
      );
      const change = Math.round(
        32 * ((result + 1) / 2 - 1 / (1 + 10 ** ((ratings[1] - ratings[0]) / 400))),
      );
      g.seats.forEach((s, i) => {
        const rival = g.seats[1 - i],
          outcome = i ? -result : result;
        if (g.ranked)
          this.sql.exec(
            'INSERT INTO ranks VALUES(?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET games=games+1,name=excluded.name,wins=wins+excluded.wins,rating=excluded.rating',
            s.id,
            s.name,
            Number(outcome > 0),
            ratings[i] + (i ? -change : change),
          );
        this.sql.exec(
          'INSERT INTO history VALUES(?,?,?,?,?,?,?)',
          s.id,
          getIsraelDateString(),
          rival.name,
          s.score,
          rival.score,
          outcome,
          Number(g.ranked),
        );
      });
    });
    this.broadcast(g, result, quitter !== undefined);
    this.schedule();
  }
  private advance(g: Game) {
    const now = Date.now();
    const gone = g.seats.findIndex((s) => s.lost && s.lost <= now);
    if (gone >= 0) return this.finish(g, gone);
    if (g.phase === 'play' && (now >= g.until || g.seats.every((s) => s.choice !== undefined))) {
      for (const s of g.seats) {
        s.gain = s.choice === g.questions[g.round].correct_index ? points(s.elapsed!) : 0;
        if (s.gain) {
          s.score += s.gain;
          s.hits++;
          s.time += s.elapsed!;
        }
      }
      g.phase = 'review';
      g.until = now + 2500;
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
      g.until = now + 30000;
    }
    this.save(g);
  }
  async alarm() {
    for (const row of this.sql.exec('SELECT data FROM games WHERE due<=?', Date.now()).toArray())
      this.advance(JSON.parse(String(row.data)));
    this.schedule();
  }
  async fetch(req: Request) {
    const p = new URL(req.url).searchParams,
      id = p.get('id')!;
    const [browser, w] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(w, [id]);
    w.serializeAttachment({ id, name: p.get('name'), avatar: p.get('avatar') });
    const g = this.current(id);
    if (g) {
      delete g.seats.find((s) => s.id === id)!.lost;
      this.advance(g);
    }
    return new Response(null, { status: 101, webSocket: browser });
  }
  webSocketClose(w: WebSocket) {
    const { id } = client(w);
    if (!this.sockets(id).some((other) => other !== w)) {
      const g = this.current(id);
      if (g) {
        g.seats.find((s) => s.id === id)!.lost = Date.now() + 15000;
        this.save(g);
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
        ranks: since
          ? this.sql
              .exec(
                `SELECT r.name,count(*) games,sum(h.outcome=1) wins,sum(h.score) rating FROM history h JOIN ranks r ON r.id=h.id WHERE h.ranked=1 AND h.day>=? GROUP BY h.id ORDER BY rating DESC,wins DESC LIMIT 50`,
                since,
              )
              .toArray()
          : this.sql
              .exec('SELECT name,games,wins,rating FROM ranks ORDER BY rating DESC,wins DESC LIMIT 50')
              .toArray(),
        history: this.sql
          .exec(
            'SELECT day,opponent,score,other,outcome FROM history WHERE id=? ORDER BY rowid DESC LIMIT 10',
            id,
          )
          .toArray(),
      });
      return;
    }
    if (!c.name) return send(w, { error: 'auth' });
    const g = this.current(id);
    if (g) {
      if (m.match !== g.id) return;
      const i = g.seats.findIndex((s) => s.id === id),
        s = g.seats[i];
      if (m.action === 'leave') return this.finish(g, i);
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
        s.elapsed = 30000 + now - g.until;
        this.advance(g);
      }
      return;
    }
    if (m.action === 'leave') {
      this.sql.exec('DELETE FROM rooms WHERE id=?', id);
      delete c.wait;
      w.serializeAttachment(c);
      send(w, { duel: null });
      return;
    }
    if (m.action !== 'join' || c.wait) return;
    if (m.again && !c.rematch) return send(w, { error: 'code' });
    if (Date.now() - (c.last ?? 0) < 300) return send(w, { error: 'busy' });
    c.last = Date.now();
    w.serializeAttachment(c);
    if (m.resume === true)
      for (const x of this.sockets(id))
        if (x !== w) {
          const o = client(x);
          delete o.wait;
          x.serializeAttachment(o);
        }
    if (this.sockets(id).some((x) => client(x).wait)) return send(w, { error: 'busy' });
    if (m.code !== undefined && (typeof m.code !== 'string' || !m.code))
      return send(w, { error: 'code' });
    const code = m.private ? crypto.randomUUID().slice(0, 8) : String(m.code || '');
    if (code && !/^[0-9a-f]{8}$/.test(code)) return send(w, { error: 'code' });
    const key = m.again && c.rematch ? 'again-' + c.rematch : code || 'public';
    const rival = this.sockets().find(
      (x) => client(x).wait === key && (client(x).seen ?? 0) > Date.now() - 45000 && client(x).id !== id,
    );
    if (!rival) {
      // A private room outlives its host's connection (for example while the host shares the link
      // in another app), so a returning host can resume it instead of losing the room.
      if (m.private) {
        this.sql.exec('DELETE FROM rooms WHERE until<=?', Date.now());
        this.sql.exec('INSERT OR REPLACE INTO rooms VALUES(?,?,?)', code, id, Date.now() + 20 * 60000);
      } else if (code) {
        const room = this.sql
          .exec('SELECT id FROM rooms WHERE code=? AND until>?', code, Date.now())
          .toArray()[0];
        if (!room || (m.resume === true && room.id !== id)) return send(w, { error: 'code' });
      }
      c.wait = key;
      w.serializeAttachment(c);
      return send(w, { duel: { phase: 'waiting', code } });
    }
    if (code) this.sql.exec('DELETE FROM rooms WHERE code=?', code);
    const other = client(rival);
    delete other.wait;
    rival.serializeAttachment(other);
    await this.ctx.blockConcurrencyWhile(async () => {
      try {
        const { results } = await this.env.DB.prepare(
          `SELECT prompt,options_json,prompt_en,options_en_json,correct_index FROM questions
          WHERE active=1 AND visual_type IS NULL AND prompt_en IS NOT NULL AND json_array_length(options_en_json)=4
          AND id NOT IN (SELECT value FROM daily_games,json_each(question_ids_json) WHERE game_date>=?)
          ORDER BY random() LIMIT 10`,
        )
          .bind(getIsraelDateString())
          .all<Question>();
        if (results.length !== 10) throw Error('pool');
        this.save({
          id: crypto.randomUUID(),
          ranked: key === 'public',
          phase: 'ready',
          round: 0,
          until: Date.now() + 3000,
          questions: results,
          seats: [other, c].map(({ id, name, avatar }) => ({
            id,
            name,
            avatar,
            score: 0,
            hits: 0,
            time: 0,
            answered: false,
          })),
        });
      } catch {
        for (const x of [w, rival]) send(x, { error: 'pool', duel: null });
      }
    });
  }
}
