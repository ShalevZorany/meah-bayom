import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { LeaderboardEntry } from '../../shared/types';
import { formatIsraelShortDate } from '../../shared/israelTime';
import { AvatarIcon } from '../components/Avatars';
import { useLanguage } from '../lib/i18n';

export function LeaderboardView() {
  const { isEn } = useLanguage();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [gameDate, setGameDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .getLeaderboard(period)
      .then((res) => {
        if (!active) return;
        setEntries(res.entries);
        setGameDate(res.gameDate);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Error loading leaderboard'
              : 'שגיאה בטעינת טבלת המובילים'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [period, isEn]);

  return (
    <main className="container" style={{ paddingTop: 16 }}>
      <div className="section-head" style={{ marginTop: 4 }}>
        <h1 className="section-title" style={{ fontSize: '1.35rem' }}>
          {isEn ? 'Leaderboard' : 'טבלת המובילים'}
        </h1>
        {gameDate && (
          <span className="section-meta tabular" dir="ltr">
            {formatIsraelShortDate(gameDate)}
          </span>
        )}
      </div>

      <div className="tabs-row" role="tablist" aria-label={isEn ? 'Ranking period' : 'תקופת דירוג'}>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'daily'}
          className={`tab-btn ${period === 'daily' ? 'active' : ''}`}
          onClick={() => setPeriod('daily')}
        >
          {isEn ? 'Daily' : 'יומית'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'weekly'}
          className={`tab-btn ${period === 'weekly' ? 'active' : ''}`}
          onClick={() => setPeriod('weekly')}
        >
          {isEn ? 'Weekly' : 'שבועית'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={period === 'monthly'}
          className={`tab-btn ${period === 'monthly' ? 'active' : ''}`}
          onClick={() => setPeriod('monthly')}
        >
          {isEn ? 'Monthly' : 'חודשית'}
        </button>
      </div>

      {error && <div className="alert-box error">{error}</div>}

      {loading ? (
        <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          {isEn ? 'Loading rankings...' : 'טוען דירוגים...'}
        </div>
      ) : entries.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          {isEn
            ? 'No scores yet for this period. Start playing and claim #1!'
            : 'עדיין אין תוצאות לתקופה זו. התחל לשחק ותפוס את המקום הראשון!'}
        </div>
      ) : (
        <div role="list" aria-label={isEn ? 'Player rankings' : 'דירוג שחקנים'}>
          {entries.map((entry) => {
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
