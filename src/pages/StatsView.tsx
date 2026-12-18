import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { UserProfile, UserStats } from '../../shared/types';
import { formatIsraelShortDate } from '../../shared/israelTime';
import { AVATAR_OPTIONS, AvatarIcon } from '../components/Avatars';
import {
  AppleLogoIcon,
  BellIcon,
  CheckIcon,
  CopyIcon,
  GoogleColorIcon,
  KeyIcon,
  LogoutIcon,
  SmartphoneIcon,
  TrashIcon,
} from '../components/UiIcons';
import {
  signInWithAppleFirebase,
  signInWithGoogleFirebase,
  type FirebaseClientConfig,
} from '../lib/firebaseAuth';
import { trackEvent } from '../lib/analytics';
import { getAchievementCopy, getAvatarLabel, getCategoryLabel, useLanguage } from '../lib/i18n';

export function StatsView({
  user,
  tab,
  firebaseConfig,
  onOpenAuth,
  onOpenInstallGuide,
  onOpenReminder,
  onUserUpdated,
  onLoggedOut,
}: {
  user: UserProfile | null;
  tab: 'stats' | 'profile';
  firebaseConfig: FirebaseClientConfig | null;
  onOpenAuth: () => void;
  onOpenInstallGuide?: () => void;
  onOpenReminder?: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLoggedOut: () => void;
}) {
  const { lang, isEn, setLang } = useLanguage();
  const [stats, setStats] = useState<UserStats | null>(null);
  const [statsSubTab, setStatsSubTab] = useState<'achievements' | 'categories' | 'history'>('achievements');
  const [loading, setLoading] = useState(false);

  const [nickname, setNickname] = useState(user?.nickname ?? '');
  const [avatarId, setAvatarId] = useState(user?.avatarId ?? 'owl');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'apple' | null>(null);
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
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
      <main className="container" style={{ paddingTop: 16 }}>
        <div className="panel" style={{ textAlign: 'center' }}>
          <h1 className="section-title" style={{ marginBottom: 8 }}>
            {tab === 'stats'
              ? isEn ? 'Stats & Achievements' : 'סטטיסטיקות והישגים'
              : isEn ? 'Player Profile' : 'פרופיל שחקן'}
          </h1>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            {isEn
              ? 'Create a profile in seconds to save progress, track your day streak and appear on the leaderboard.'
              : 'צור פרופיל אישי תוך שניות כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
            {isEn ? 'Create or recover profile' : 'יצירת או שחזור פרופיל'}
          </button>
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setLang(isEn ? 'he' : 'en')}
              data-testid="settings-lang-btn-guest"
            >
              {isEn ? 'שפה: עברית' : 'Language: English'}
            </button>
          </div>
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

    const handleLinkProvider = async (provider: 'google' | 'apple') => {
      if (!firebaseConfig) {
        setError('חיבור חברתי לא מוגדר כרגע בשרת');
        return;
      }
      setError('');
      setMsg('');
      setLinkingProvider(provider);
      try {
        localStorage.setItem('mb_link_provider', provider);
        const idToken =
          provider === 'apple'
            ? await signInWithAppleFirebase(firebaseConfig)
            : await signInWithGoogleFirebase(firebaseConfig);
        if (!idToken) return; // Redirecting fallback
        localStorage.removeItem('mb_link_provider');
        const res = await api.linkGoogle({ idToken });
        onUserUpdated(res.user);
        trackEvent('account_linked', { method: provider });
        setMsg(
          provider === 'apple'
            ? 'הפרופיל שלך שויך בהצלחה לחשבון אפל'
            : 'הפרופיל שלך שויך בהצלחה לחשבון גוגל'
        );
      } catch (err: unknown) {
        localStorage.removeItem('mb_link_provider');
        const code = (err as { code?: string })?.code;
        if (code === 'auth/popup-closed-by-user') {
          setError('חלון ההתחברות נסגר לפני השלמת השיוך.');
        } else {
          setError(err instanceof Error ? err.message : 'שיוך החשבון נכשל');
        }
      } finally {
        setLinkingProvider(null);
      }
    };

    const handleRotateCode = async () => {
      setError('');
      setCodeCopied(false);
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
      <main className="container" style={{ paddingTop: 10 }}>
        {msg && <div className="alert-box info" style={{ padding: '8px 12px', marginBottom: 8 }}>{msg}</div>}
        {error && <div className="alert-box error" style={{ padding: '8px 12px', marginBottom: 8 }}>{error}</div>}

        <section className="panel" style={{ padding: 13, marginBottom: 10 }}>
          <label style={{ fontSize: '0.84rem', fontWeight: 700, display: 'block', marginBottom: 8 }}>
            {isEn ? 'Language' : 'שפה'}
          </label>
          <div className="tabs-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              type="button"
              className={`tab-btn ${!isEn ? 'active' : ''}`}
              onClick={() => setLang('he')}
              data-testid="settings-lang-he"
            >
              עברית
            </button>
            <button
              type="button"
              className={`tab-btn ${isEn ? 'active' : ''}`}
              onClick={() => setLang('en')}
              data-testid="settings-lang-en"
            >
              English
            </button>
          </div>
        </section>

        <form className="panel" onSubmit={handleSaveProfile} style={{ padding: 13, marginBottom: 10 }}>
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="edit-nick" style={{ fontSize: '0.84rem' }}>כינוי במשחק</label>
            <input
              id="edit-nick"
              className="input"
              style={{ minHeight: 40, padding: '7px 10px' }}
              value={nickname}
              minLength={2}
              maxLength={24}
              required
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 10 }}>
            <label style={{ fontSize: '0.84rem' }}>דמות פרופיל</label>
            <div className="avatar-grid" style={{ gap: 6 }}>
              {AVATAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`avatar-choice ${avatarId === opt.id ? 'selected' : ''}`}
                  style={{ padding: '6px 2px', gap: 2 }}
                  onClick={() => setAvatarId(opt.id)}
                >
                  <AvatarIcon avatarId={opt.id} size={32} />
                  <span>{getAvatarLabel(opt.id, lang, opt.label)}</span>
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-sm btn-block">
            <CheckIcon size={16} />
            <span>שמור שינויים</span>
          </button>
        </form>

        <section className="panel" style={{ padding: 13 }}>
          <div style={{ display: 'grid', gap: 8 }}>
            {user.hasGoogle ? (
              <div
                className="alert-box info"
                style={{
                  marginBottom: 0,
                  padding: '9px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                {user.authProvider === 'apple' ? (
                  <AppleLogoIcon size={17} />
                ) : (
                  <GoogleColorIcon size={17} />
                )}
                <span>
                  {user.authProvider === 'apple'
                    ? 'הפרופיל משויך ומגובה בחשבון אפל'
                    : 'הפרופיל משויך ומגובה בחשבון גוגל'}
                </span>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-apple btn-sm"
                  onClick={() => handleLinkProvider('apple')}
                  disabled={linkingProvider !== null}
                  data-testid="link-apple-btn"
                >
                  <AppleLogoIcon size={16} />
                  <span>{linkingProvider === 'apple' ? 'משייך...' : 'שייך לאפל'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-google btn-sm"
                  onClick={() => handleLinkProvider('google')}
                  disabled={linkingProvider !== null}
                  data-testid="link-google-btn"
                >
                  <GoogleColorIcon size={16} />
                  <span>{linkingProvider === 'google' ? 'משייך...' : 'שייך לגוגל'}</span>
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {onOpenReminder && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReminder}>
                  <BellIcon size={16} />
                  <span>תזכורת יומית</span>
                </button>
              )}
              {onOpenInstallGuide && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenInstallGuide}>
                  <SmartphoneIcon size={16} />
                  <span>הוספה למסך הבית</span>
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRotateCode}>
                <KeyIcon size={16} />
                <span>קוד שחזור</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await api.logout();
                  onLoggedOut();
                }}
              >
                <LogoutIcon size={16} />
                <span>התנתק</span>
              </button>
            </div>

            <button
              type="button"
              className="text-link-btn"
              style={{
                color: 'var(--wrong)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                marginTop: 2,
              }}
              onClick={() => setConfirmDelete(true)}
            >
              <TrashIcon size={14} />
              <span>מחיקת פרופיל ונתונים לצמיתות</span>
            </button>
          </div>
        </section>

        {newRecoveryCode && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="קוד שחזור חדש">
            <div className="modal-sheet">
              <h2 className="modal-title">קוד שחזור חדש</h2>
              <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                שמור קוד זה להתחברות ממכשיר אחר. הקוד הקודם בוטל.
              </p>
              <div className="recovery-code-box" data-testid="rotated-recovery-code">
                {newRecoveryCode}
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(newRecoveryCode);
                      setCodeCopied(true);
                    } catch {
                      setCodeCopied(false);
                    }
                  }}
                >
                  {codeCopied ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
                  <span>{codeCopied ? 'הקוד הועתק' : 'העתק קוד'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={() => setNewRecoveryCode(null)}
                >
                  סגירה
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="אישור מחיקת פרופיל">
            <div className="modal-sheet">
              <h2 className="modal-title" style={{ color: 'var(--wrong)' }}>מחיקת פרופיל לצמיתות</h2>
              <p style={{ marginTop: 0, fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
                פעולה זו מוחקת את הפרופיל, ההיסטוריה והתוצאות שלך ממסד הנתונים ולא ניתנת לביטול.
              </p>
              <div style={{ display: 'grid', gap: 8 }}>
                <button type="button" className="btn btn-danger btn-block" onClick={handleDeleteAccount}>
                  <TrashIcon size={16} />
                  <span>אישור מחיקה סופית</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={() => setConfirmDelete(false)}
                >
                  ביטול
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  // Stats tab — compact zero-scroll layout with internal sub-tabs
  return (
    <main className="container" style={{ paddingTop: 10 }}>
      {loading || !stats ? (
        <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          טוען נתונים...
        </div>
      ) : (
        <>
          <div className="hero-metrics" style={{ marginBottom: 8 }}>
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
              <span className="metric-label">רצף שיא</span>
            </div>
          </div>

          <div className="hero-metrics" style={{ marginBottom: 10 }}>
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
              <span className="metric-label">שיא ימים</span>
            </div>
          </div>

          <div className="tabs-row" style={{ marginBottom: 10 }}>
            <button
              type="button"
              className={`tab-btn ${statsSubTab === 'achievements' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('achievements')}
            >
              הישגים ({stats.achievements.filter((a) => a.unlocked).length}/{stats.achievements.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${statsSubTab === 'categories' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('categories')}
            >
              קטגוריות
            </button>
            <button
              type="button"
              className={`tab-btn ${statsSubTab === 'history' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('history')}
            >
              ימים קודמים
            </button>
          </div>

          {statsSubTab === 'achievements' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 7 }}>
              {stats.achievements.map((a) => (
                <div
                  key={a.id}
                  className="panel"
                  style={{
                    padding: '9px 10px',
                    borderColor: a.unlocked ? 'var(--accent-warm)' : 'var(--border-soft)',
                    background: a.unlocked ? 'var(--accent-warm-soft)' : 'var(--bg-surface)',
                    opacity: a.unlocked ? 1 : 0.76,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 4 }}>
                    <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '0.86rem' }}>
                      {getAchievementCopy(a, lang).title}
                    </span>
                    <span className="tabular" style={{ fontSize: '0.72rem', fontWeight: 800 }}>
                      {a.unlocked ? 'הושג' : a.progressText}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {getAchievementCopy(a, lang).description}
                  </div>
                </div>
              ))}
            </div>
          )}

          {statsSubTab === 'categories' && (
            <div
              className="panel"
              style={{
                padding: 12,
                display: 'grid',
                gap: 7,
                maxHeight: '46dvh',
                overflowY: 'auto',
              }}
            >
              {stats.categoryStats.map((cs) => (
                <div key={cs.categoryId}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700 }}>
                    <span>{getCategoryLabel(cs.categoryId, lang, cs.nameHe)}</span>
                    <span className="tabular">
                      {cs.answered > 0 ? `${cs.accuracy}% (${cs.correct}/${cs.answered})` : 'טרם שוחק'}
                    </span>
                  </div>
                  <div className="daily-meter-track" style={{ height: 6, margin: '3px 0 0' }}>
                    <div className="daily-meter-fill" style={{ width: `${cs.accuracy}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {statsSubTab === 'history' && (
            <div
              className="panel"
              style={{
                padding: 12,
                display: 'grid',
                gap: 7,
                maxHeight: '46dvh',
                overflowY: 'auto',
              }}
            >
              {stats.recentDays.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--ink-secondary)', fontSize: '0.88rem' }}>
                  עדיין אין היסטוריית ימים קודמים.
                </div>
              ) : (
                stats.recentDays.map((d) => (
                  <div
                    key={d.gameDate}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border-soft)',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span className="tabular" dir="ltr" style={{ fontWeight: 700 }}>
                      {formatIsraelShortDate(d.gameDate)}
                    </span>
                    <span className="tabular">
                      {d.score} נק' ({d.correctCount}/{d.answeredCount})
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
