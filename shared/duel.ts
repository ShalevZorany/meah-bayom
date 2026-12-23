export function points(ms: number) {
  return ms < 0 || ms > 30000 ? 0 : 40 - 5 * Math.max(0, Math.ceil(ms / 5000) - 1);
}

export type Player = {
  name: string;
  avatar: string;
  score: number;
  hits: number;
  time: number;
  answered: boolean;
  gain?: number;
  ready?: boolean;
  isHost?: boolean;
  left?: boolean;
  place?: number;
};

export function compare(a: Player, b: Player) {
  if (!!a.left !== !!b.left) return a.left ? -1 : 1;
  return a.score - b.score || a.hits - b.hits || b.time - a.time;
}

export type Duel = {
  phase: 'waiting' | 'ready' | 'play' | 'review' | 'done';
  code?: string;
  match?: string;
  round?: number;
  remaining?: number;
  players?: Player[];
  lobby?: Player[];
  minPlayers?: number;
  maxPlayers?: number;
  selfReady?: boolean;
  prompt?: string;
  options?: string[];
  selected?: number;
  correct?: number;
  outcome?: number;
  place?: number;
  quit?: boolean;
  mode?: string;
  ranked?: boolean;
};

export type Rank = { name: string; games: number; wins: number; rating: number };
