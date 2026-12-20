import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { formatIsraelShortDate } from '../../shared/israelTime';
import { AvatarIcon } from '../components/Avatars';
import { useLanguage } from '../lib/i18n';

type Leaderboard = Awaited<ReturnType<typeof api.getLeaderboard>>;

export function LeaderboardView() {
  const { isEn } = useLanguage();
  const [period, setPeriod] = useState<Leaderboard['period']>('daily');
  const [result, setResult] = useState<Leaderboard | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');

  const selectPeriod = (next: Leaderboard['period']) => {
    if (next === period && !error) return;
    setResult(null);
    setError('');
    if (next === period) setRetry((n) => n + 1);
    else setPeriod(next);
  };

  useEffect(() => {
    let active = true;
    api
      .getLeaderboard(period)
      .then((res) => {
        if (!active) return;
        if (res.period !== period || !Array.isArray(res.entries)) throw new Error();
        setResult(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : isEn
              ? 'Error loading leaderboard'
              : 'לא ניתן לטעון את טבלת המובילים. בדקו את החיבור לאינטרנט ונסו שוב.'
        );
      });
    return () => {
      active = false;
    };
  }, [period, isEn, retry]);

  return (
    <main className="container" style={{ paddingTop: 16 }}>
      <div className="section-head" style={{ marginTop: 4 }}>
        <h1 className="section-title" style={{ fontSize: '1.35rem' }}>
          {isEn ? 'Leaderboard' : 'טבלת המובילים'}
        </h1>
        {result && (
          <span className="section-meta tabular" dir="ltr">
            {formatIsraelShortDate(result.gameDate)}
          </span>
        )}
      </div>

      <div className="tabs-row" role="tablist" aria-label={isEn ? 'Ranking period' : 'תקופת דירוג'}>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'daily'}
          className={`tab-btn ${period === 'daily' ? 'active' : ''}`}
          onClick={() => selectPeriod('daily')}
        >
          {isEn ? 'Daily' : 'יומית'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'weekly'}
          className={`tab-btn ${period === 'weekly' ? 'active' : ''}`}
          onClick={() => selectPeriod('weekly')}
        >
          {isEn ? 'Weekly' : 'שבועית'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'monthly'}
          className={`tab-btn ${period === 'monthly' ? 'active' : ''}`}
          onClick={() => selectPeriod('monthly')}
        >
          {isEn ? 'Monthly' : 'חודשית'}
        </button>
      </div>

      {error ? (
        <div className="panel" style={{ textAlign: 'center' }}>
          <div className="alert-box error" role="alert">{error}</div>
          <button type="button" className="btn btn-primary" onClick={() => selectPeriod(period)}>
            {isEn ? 'Try again' : 'ניסיון חוזר'}
          </button>
        </div>
      ) : !result ? (
        <div className="panel" role="status" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          {isEn ? 'Loading rankings...' : 'טוען דירוגים...'}
        </div>
      ) : result.entries.length === 0 ? (
        <div className="panel" role="status" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          {isEn
            ? 'No scores yet for this period. Start playing and claim #1!'
            : 'עדיין אין תוצאות לתקופה זו. התחל לשחק ותפוס את המקום הראשון!'}
        </div>
      ) : (
        <div role="list" aria-label={isEn ? 'Player rankings' : 'דירוג שחקנים'}>
          {result.entries.map((entry) => {
            const rankCls =
              entry.rank === 1 ? 'top1' : entry.rank === 2 ? 'top2' : entry.rank === 3 ? 'top3' : '';
            return (
              <div
                key={entry.userId}
                role="listitem"
                className={`lb-row ${entry.isCurrentUser ? 'me' : ''}`}
                data-testid={`lb-row-${entry.nickname}`}
              >
                <span className={`lb-rank tabular ${rankCls}`}>{entry.rank}</span>
                <AvatarIcon avatarId={entry.avatarId} size={38} />
                <div className="lb-info">
                  <div className="lb-name">
                    {entry.nickname} {entry.isCurrentUser ? (isEn ? '(You)' : '(אתה)') : ''}
                  </div>
                  <div className="lb-sub tabular">
                    {isEn
                      ? `${entry.correctCount}/${entry.answeredCount} correct | Best streak ${entry.bestStreak}`
                      : `${entry.correctCount}/${entry.answeredCount} נכונות | רצף שיא ${entry.bestStreak}`}
                  </div>
                </div>
                <div className="lb-score tabular">{entry.score}</div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
