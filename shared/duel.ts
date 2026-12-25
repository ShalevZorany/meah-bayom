export const CORRECT_POINTS = 10;
export const ROUND_MS = 30_000;

// Match the countdown: a partially remaining second still shows on the clock.
export function points(ms: number, correct: boolean) {
  if (!correct || !Number.isFinite(ms) || ms < 0 || ms > ROUND_MS) return 0;
  return CORRECT_POINTS + Math.ceil((ROUND_MS - ms) / 1000);
}

export type Player = {
  name: string;
  avatar: string;
  score: number;
  hits: number;
  time: number;
  answered: boolean;
  choice?: number;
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
  publicLobby?: boolean;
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
