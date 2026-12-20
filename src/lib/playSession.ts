import { QUESTION_TIME_SECONDS, type ClientQuestion } from '../../shared/types';

type Position = Pick<ClientQuestion, 'order' | 'round' | 'answered'>;

export type PlayTarget = 'resume' | number;

export type AnswerChoice = number | 'timeout';

export function pendingChoice(saved: string | null): AnswerChoice | null {
  if (saved === 'timeout') return saved;
  return saved && /^[0-3]$/.test(saved) ? Number(saved) : null;
}

export function missedQuestions(questions: ClientQuestion[]) {
  return questions.filter((q): q is ClientQuestion & { correctIndex: number } =>
    q.answered && q.isCorrect === false && q.correctIndex !== undefined
    && (q.timedOut === true || q.selectedIndex !== undefined)
  );
}

export function startQuestion(questions: Position[], target: PlayTarget = 'resume') {
  const firstOpen = questions.find(q => !q.answered);
  if (target !== 'resume' && (!firstOpen || target < firstOpen.round)) {
    return questions.find(q => q.round === target) ?? firstOpen ?? questions[0];
  }
  return firstOpen ?? questions[0];
}

export function nextQuestion(questions: Position[], current: Position, justAnswered: boolean) {
  const round = questions.filter(q => q.round === current.round);
  const remaining = round.filter(q => !q.answered);
  if (remaining.length) return remaining.find(q => q.order > current.order) ?? remaining[0];
  // Reviewing a completed round should still show each explanation in order.
  return justAnswered ? undefined : round.find(q => q.order > current.order);
}

export function nextRound(questions: Position[], round: number) {
  const firstOpen = questions.find(q => !q.answered);
  if (firstOpen) return firstOpen.round === round ? undefined : firstOpen;
  return questions.find(q => q.round > round);
}

export function questionDeadline(saved: string | null, now: number) {
  const limit = now + QUESTION_TIME_SECONDS * 1000;
  if (saved?.startsWith('paused:')) {
    const remaining = Number(saved.slice(7));
    if (Number.isFinite(remaining) && remaining >= 0) return Math.min(now + remaining, limit);
  }
  const previous = Number(saved);
  return Number.isFinite(previous) && previous > 0 ? Math.min(previous, limit) : limit;
}

export function secondsRemaining(deadline: number, now: number) {
  return Math.max(0, Math.min(QUESTION_TIME_SECONDS, Math.ceil((deadline - now) / 1000)));
}
