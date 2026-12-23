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
};
export function compare(a: Player, b: Player) {
  return a.score - b.score || a.hits - b.hits || b.time - a.time;
}
export type Duel = {
  phase: 'waiting' | 'ready' | 'play' | 'review' | 'done';
  code?: string;
  match?: string;
  round?: number;
  remaining?: number;
  players?: Player[];
  prompt?: string;
  options?: string[];
  selected?: number;
  correct?: number;
  outcome?: number;
  quit?: boolean;
  ranked?: boolean;
};
export type Rank = { name: string; games: number; wins: number; rating: number };
