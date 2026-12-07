import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { UserProfile, UserStats } from '../../shared/types';
import { AVATAR_OPTIONS, AvatarIcon } from '../components/Avatars';

export function StatsView({
  user,
  tab,
  onOpenAuth,
  onUserUpdated,
  onLoggedOut,
}: {
  user: UserProfile | null;
  tab: 'stats' | 'profile';
  onOpenAuth: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLoggedOut: () => void;
}) {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [nickname, setNickname] = useState(user?.nickname ?? '');
  const [avatarId, setAvatarId] = useState(user?.avatarId ?? 'owl');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setNickname(user?.nickname ?? '');
    setAvatarId(user?.avatarId ?? 'owl');
  }, [user]);

  useEffect(() => {
    if (!user || tab !== 'stats') return;
    let active = true;
    setLoading(true);
    api
      .getMyStats()
      .then((res) => {
        if (active) setStats(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, tab]);

  if (!user) {
    return (
      <main className="container" style={{ paddingTop: 20 }}>
        <div className="panel" style={{ textAlign: 'center' }}>
          <h1 className="section-title" style={{ marginBottom: 8 }}>
            {tab === 'stats' ? 'סטטיסטיקות והישגים' : 'פרופיל שחקן'}
          </h1>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            צור פרופיל אישי תוך שניות כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
            יצירת או שחזור פרופיל
          </button>
        </div>
      </main>
    );
  }

  if (tab === 'profile') {
    const handleSaveProfile = async (e: React.FormEvent) => {
      e.preventDefault();
      setError('');
      setMsg('');
      try {
        const res = await api.updateProfile({ nickname, avatarId });
        onUserUpdated(res.user);
        setMsg('הפרופיל עודכן בהצלחה');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'שגיאה בעדכון הפרופיל');
      }
    };

    const handleRotateCode = async () => {
      setError('');
      try {
        const res = await api.rotateRecovery();
        setNewRecoveryCode(res.recoveryCode);
      } catch {
        setError('לא ניתן היה להפיק קוד שחזור חדש');
      }
    };

    const handleDeleteAccount = async () => {
      try {
        await api.deleteAccount();
        onLoggedOut();
      } catch {
        setError('שגיאה במחיקת הפרופיל');
      }
    };

    return (
      <main className="container" style={{ paddingTop: 16 }}>
        <h1 className="section-title" style={{ fontSize: '1.35rem', marginBottom: 14 }}>
          הגדרות פרופיל
        </h1>

        {msg && <div className="alert-box info">{msg}</div>}
        {error && <div className="alert-box error">{error}</div>}

        <form className="panel" onSubmit={handleSaveProfile} style={{ marginBottom: 14 }}>
          <div className="field">
            <label htmlFor="edit-nick">כינוי במשחק</label>
            <input
              id="edit-nick"
              className="input"
              value={nickname}
              minLength={2}
              maxLength={24}
              required
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>
          <div className="field">
            <label>דמות פרופיל</label>
            <div className="avatar-grid">
              {AVATAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`avatar-choice ${avatarId === opt.id ? 'selected' : ''}`}
                  onClick={() => setAvatarId(opt.id)}
                >
                  <AvatarIcon avatarId={opt.id} size={40} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-block">
            שמור שינויים
          </button>
        </form>

        <section className="panel" style={{ marginBottom: 14 }}>
          <h2 className="section-title" style={{ fontSize: '1.05rem', marginBottom: 6 }}>
            שחזור גישה למכשיר אחר
          </h2>
          <p style={{ marginTop: 0, fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
            אפשר להפיק קוד שחזור חדש בכל עת. הקוד הקודם יבוטל מיד.
          </p>
          {newRecoveryCode && (
            <div className="recovery-code-box" data-testid="rotated-recovery-code">
              {newRecoveryCode}
            </div>
          )}
          <div style={{ display: 'grid', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-block" onClick={handleRotateCode}>
              הפק קוד שחזור חדש
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={async () => {
                await api.logout();
                onLoggedOut();
              }}
            >
              התנתק מהמכשיר הזה
            </button>
          </div>
        </section>

        <section className="panel" style={{ borderColor: 'var(--wrong)' }}>
          <h2 className="section-title" style={{ fontSize: '1.05rem', color: 'var(--wrong)', marginBottom: 6 }}>
            מחיקת פרופיל ונתונים
          </h2>
          <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            פעולה זו מוחקת לצמיתות את הפרופיל, ההיסטוריה והתוצאות שלך ממסד הנתונים.
          </p>
          {!confirmDelete ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirmDelete(true)}
            >
              מחק את הפרופיל שלי
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-danger btn-sm" onClick={handleDeleteAccount}>
                אישור מחיקה סופית
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmDelete(false)}
              >
                ביטול
              </button>
            </div>
          )}
        </section>
      </main>
    );
  }

  // Stats tab
  return (
    <main className="container" style={{ paddingTop: 16 }}>
      <h1 className="section-title" style={{ fontSize: '1.35rem', marginBottom: 14 }}>
        הסטטיסטיקות של {user.nickname}
      </h1>

      {loading || !stats ? (
        <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          טוען נתונים...
        </div>
      ) : (
        <>
          <div className="hero-metrics">
            <div className="metric-box">
              <span className="metric-value tabular">{stats.bestDailyScore}</span>
              <span className="metric-label">שיא יומי</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{stats.overallAccuracy}%</span>
              <span className="metric-label">דיוק כללי</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{stats.bestAnswerStreak}</span>
              <span className="metric-label">שיא רצף תשובות</span>
            </div>
          </div>

          <div className="hero-metrics">
            <div className="metric-box">
              <span className="metric-value tabular">{stats.totalDaysPlayed}</span>
              <span className="metric-label">ימי משחק</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{stats.averageDailyScore}</span>
              <span className="metric-label">ממוצע יומי</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{stats.longestDayStreak}</span>
              <span className="metric-label">שיא רצף ימים</span>
            </div>
          </div>

          <div className="section-head">
            <h2 className="section-title">הישגים ואבני דרך</h2>
            <span className="section-meta tabular">
              {stats.achievements.filter((a) => a.unlocked).length}/{stats.achievements.length}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
            {stats.achievements.map((a) => (
              <div
                key={a.id}
                className="panel"
                style={{
                  padding: 12,
                  borderColor: a.unlocked ? 'var(--accent-warm)' : 'var(--border-soft)',
                  background: a.unlocked ? 'var(--accent-warm-soft)' : 'var(--bg-surface)',
                  opacity: a.unlocked ? 1 : 0.72,
                }}
              >
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.95rem' }}>
                  {a.title}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: 4 }}>
                  {a.description}
                </div>
                <div className="tabular" style={{ fontSize: '0.76rem', fontWeight: 800, marginTop: 6 }}>
                  {a.unlocked ? 'הושג' : a.progressText}
                </div>
              </div>
            ))}
          </div>

          <div className="section-head">
            <h2 className="section-title">דיוק לפי קטגוריות</h2>
          </div>
          <div className="panel" style={{ display: 'grid', gap: 10 }}>
            {stats.categoryStats.map((cs) => (
              <div key={cs.categoryId}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', fontWeight: 700 }}>
                  <span>{cs.nameHe}</span>
                  <span className="tabular">
                    {cs.answered > 0 ? `${cs.accuracy}% (${cs.correct}/${cs.answered})` : 'טרם שוחק'}
                  </span>
                </div>
                <div className="daily-meter-track" style={{ height: 8, margin: '5px 0 0' }}>
                  <div className="daily-meter-fill" style={{ width: `${cs.accuracy}%` }} />
                </div>
              </div>
            ))}
          </div>

          {stats.recentDays.length > 0 && (
            <>
              <div className="section-head">
                <h2 className="section-title">השוואה לימים קודמים</h2>
              </div>
              <div className="panel" style={{ display: 'grid', gap: 8 }}>
                {stats.recentDays.map((d) => (
                  <div
                    key={d.gameDate}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border-soft)',
                      fontSize: '0.9rem',
                    }}
                  >
                    <span className="tabular" style={{ fontWeight: 700 }}>{d.gameDate}</span>
                    <span className="tabular">
                      {d.score} נק' ({d.correctCount}/{d.answeredCount})
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
