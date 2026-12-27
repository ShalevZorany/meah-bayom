import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { FirebaseClientConfig, UserProfile, UserStats } from '../../shared/types';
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
  const t = (he: string, eng: string) => (isEn ? eng : he);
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
              ? t('סטטיסטיקות והישגים', 'Stats & Achievements')
              : t('פרופיל שחקן', 'Player Profile')}
          </h1>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            {t(
              'צור פרופיל אישי תוך שניות כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.',
              'Create a profile in seconds to save progress, track your day streak and appear on the leaderboard.',
            )}
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
            {t('יצירת או שחזור פרופיל', 'Create or recover profile')}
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
        setMsg(t('הפרופיל עודכן בהצלחה', 'Profile updated successfully'));
      } catch (err) {
        setError(err instanceof Error ? err.message : t('שגיאה בעדכון הפרופיל', 'Failed to update profile'));
      }
    };

    const handleLinkProvider = async (provider: 'google' | 'apple') => {
      if (!firebaseConfig) {
        setError(t('חיבור חברתי לא מוגדר כרגע בשרת', 'Social sign-in is not configured on the server'));
        return;
      }
      setError('');
      setMsg('');
      setLinkingProvider(provider);
      try {
        localStorage.setItem('mb_link_provider', provider);
        const { signInWithAppleFirebase, signInWithGoogleFirebase } = await import('../lib/firebaseAuth');
        const idToken =
          provider === 'apple'
            ? await signInWithAppleFirebase(firebaseConfig)
            : await signInWithGoogleFirebase(firebaseConfig);
        if (!idToken) return;
        localStorage.removeItem('mb_link_provider');
        const res = await api.linkGoogle({ idToken });
        onUserUpdated(res.user);
        trackEvent('account_linked', { method: provider });
        setMsg(
          provider === 'apple'
            ? t('הפרופיל שלך שויך בהצלחה לחשבון אפל', 'Your profile is now linked to Apple')
            : t('הפרופיל שלך שויך בהצלחה לחשבון גוגל', 'Your profile is now linked to Google'),
        );
      } catch (err: unknown) {
        localStorage.removeItem('mb_link_provider');
        const code = (err as { code?: string })?.code;
        if (code === 'auth/popup-closed-by-user') {
          setError(t('חלון ההתחברות נסגר לפני השלמת השיוך.', 'Sign-in window closed before completing link.'));
        } else {
          setError(err instanceof Error ? err.message : t('שיוך החשבון נכשל', 'Account linking failed'));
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
        setError(t('לא ניתן היה להפיק קוד שחזור חדש', 'Could not generate a new recovery code'));
      }
    };

    const handleDeleteAccount = async () => {
      try {
        await api.deleteAccount();
        onLoggedOut();
      } catch {
        setError(t('שגיאה במחיקת הפרופיל', 'Error deleting profile'));
      }
    };

    const backupLabel = user.hasGoogle
      ? user.authProvider === 'apple'
        ? t('מגובה בחשבון אפל', 'Backed up with Apple')
        : t('מגובה בחשבון גוגל', 'Backed up with Google')
      : t('פרופיל מקומי (קוד שחזור)', 'Local profile (recovery code)');

    return (
      <main className="container" style={{ paddingTop: 12, paddingBottom: 20 }}>
        {msg && <div className="alert-box info">{msg}</div>}
        {error && <div className="alert-box error">{error}</div>}

        <section className="panel profile-hero-card">
          <AvatarIcon avatarId={user.avatarId} size={52} />
          <div className="profile-hero-info">
            <h1 className="profile-hero-name">{user.nickname}</h1>
            <span className={`stats-status-pill ${user.hasGoogle ? 'ok' : ''}`}>
              {backupLabel}
            </span>
          </div>
        </section>

        <section className="panel" style={{ padding: 14, marginBottom: 10 }}>
          <span className="profile-section-label">{t('שפה', 'Language')}</span>
          <div className="tabs-row" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 0 }}>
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

        <form className="panel" onSubmit={handleSaveProfile} style={{ padding: 14, marginBottom: 10 }}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="edit-nick" className="profile-section-label" style={{ marginBottom: 0 }}>
              {t('כינוי במשחק', 'Nickname')}
            </label>
            <input
              id="edit-nick"
              className="input"
              style={{ minHeight: 42, padding: '8px 12px' }}
              value={nickname}
              minLength={2}
              maxLength={24}
              required
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span className="profile-section-label" style={{ marginBottom: 0 }}>
              {t('דמות פרופיל', 'Avatar')}
            </span>
            <div className="avatar-grid" style={{ gap: 7 }}>
              {AVATAR_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`avatar-choice ${avatarId === opt.id ? 'selected' : ''}`}
                  style={{ padding: '7px 2px', gap: 3 }}
                  onClick={() => setAvatarId(opt.id)}
                >
                  <AvatarIcon avatarId={opt.id} size={32} />
                  <span>{getAvatarLabel(opt.id, lang, opt.label)}</span>
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-block">
            <CheckIcon size={17} />
            <span>{t('שמור שינויים', 'Save changes')}</span>
          </button>
        </form>

        <section className="panel" style={{ padding: 14 }}>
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
                    ? t('הפרופיל משויך ומגובה בחשבון אפל', 'Profile linked and backed up with Apple')
                    : t('הפרופיל משויך ומגובה בחשבון גוגל', 'Profile linked and backed up with Google')}
                </span>
              </div>
            ) : (
              <div className="profile-action-grid">
                <button
                  type="button"
                  className="btn btn-apple btn-sm"
                  onClick={() => handleLinkProvider('apple')}
                  disabled={linkingProvider !== null}
                  data-testid="link-apple-btn"
                >
                  <AppleLogoIcon size={16} />
                  <span>{linkingProvider === 'apple' ? t('משייך...', 'Linking...') : t('שייך לאפל', 'Link Apple')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-google btn-sm"
                  onClick={() => handleLinkProvider('google')}
                  disabled={linkingProvider !== null}
                  data-testid="link-google-btn"
                >
                  <GoogleColorIcon size={16} />
                  <span>{linkingProvider === 'google' ? t('משייך...', 'Linking...') : t('שייך לגוגל', 'Link Google')}</span>
                </button>
              </div>
            )}

            <div className="profile-action-grid">
              {onOpenReminder && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReminder}>
                  <BellIcon size={15} />
                  <span>{t('תזכורת יומית', 'Daily reminder')}</span>
                </button>
              )}
              {onOpenInstallGuide && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenInstallGuide}>
                  <SmartphoneIcon size={15} />
                  <span>{t('למסך הבית', 'Add app')}</span>
                </button>
              )}
            </div>

            <div className="profile-action-grid">
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRotateCode}>
                <KeyIcon size={15} />
                <span>{t('קוד שחזור', 'Recovery code')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await api.logout();
                  onLoggedOut();
                }}
              >
                <LogoutIcon size={15} />
                <span>{t('התנתק', 'Sign out')}</span>
              </button>
            </div>

            <div className="profile-danger-zone">
              <button
                type="button"
                className="text-link-btn profile-delete-btn"
                onClick={() => setConfirmDelete(true)}
              >
                <TrashIcon size={14} />
                <span>{t('מחיקת פרופיל ונתונים לצמיתות', 'Delete profile & data permanently')}</span>
              </button>
            </div>
          </div>
        </section>

        {newRecoveryCode && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t('קוד שחזור חדש', 'New recovery code')}>
            <div className="modal-sheet">
              <h2 className="modal-title">{t('קוד שחזור חדש', 'New recovery code')}</h2>
              <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                {t(
                  'שמור קוד זה להתחברות ממכשיר אחר. הקוד הקודם בוטל.',
                  'Save this code to sign in from another device. The previous code has been revoked.',
                )}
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
                  <span>{codeCopied ? t('הקוד הועתק', 'Code copied') : t('העתק קוד', 'Copy code')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={() => setNewRecoveryCode(null)}
                >
                  {t('סגירה', 'Close')}
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t('אישור מחיקת פרופיל', 'Confirm profile deletion')}>
            <div className="modal-sheet">
              <h2 className="modal-title" style={{ color: 'var(--wrong)' }}>
                {t('מחיקת פרופיל לצמיתות', 'Delete profile permanently')}
              </h2>
              <p style={{ marginTop: 0, fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
                {t(
                  'פעולה זו מוחקת את הפרופיל, ההיסטוריה והתוצאות שלך ממסד הנתונים ולא ניתנת לביטול.',
                  'This permanently deletes your profile, history and scores from the database and cannot be undone.',
                )}
              </p>
              <div style={{ display: 'grid', gap: 8 }}>
                <button type="button" className="btn btn-danger btn-block" onClick={handleDeleteAccount}>
                  <TrashIcon size={16} />
                  <span>{t('אישור מחיקה סופית', 'Confirm permanent deletion')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={() => setConfirmDelete(false)}
                >
                  {t('ביטול', 'Cancel')}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  // Stats tab — natural page scroll (no nested scroll containers), unified KPIs, balanced grid
  const unlockedCount = stats ? stats.achievements.filter((a) => a.unlocked).length : 0;

  return (
    <main className="container" style={{ paddingTop: 12, paddingBottom: 20 }}>
      <div className="section-head" style={{ margin: '0 0 10px' }}>
        <h1 className="section-title" style={{ fontSize: '1.3rem' }}>
          {t('סטטיסטיקה והישגים', 'Stats & Achievements')}
        </h1>
      </div>

      {loading || !stats ? (
        <div className="panel" role="status" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
          {t('טוען נתונים...', 'Loading stats...')}
        </div>
      ) : (
        <>
          <section className="panel stats-kpi-panel" aria-label={t('מדדים עיקריים', 'Key metrics')}>
            <div className="stats-kpi-grid">
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.bestDailyScore}</span>
                <span className="metric-label">{t('שיא יומי', 'Daily Best')}</span>
              </div>
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.overallAccuracy}%</span>
                <span className="metric-label">{t('דיוק כללי', 'Accuracy')}</span>
              </div>
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.bestAnswerStreak}</span>
                <span className="metric-label">{t('רצף שיא', 'Best Streak')}</span>
              </div>
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.totalDaysPlayed}</span>
                <span className="metric-label">{t('ימי משחק', 'Days Played')}</span>
              </div>
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.averageDailyScore}</span>
                <span className="metric-label">{t('ממוצע יומי', 'Daily Avg')}</span>
              </div>
              <div className="stats-kpi-cell">
                <span className="metric-value tabular">{stats.longestDayStreak}</span>
                <span className="metric-label">{t('שיא ימים', 'Best Days')}</span>
              </div>
            </div>
          </section>

          <div className="tabs-row" style={{ marginBottom: 12 }} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={statsSubTab === 'achievements'}
              className={`tab-btn ${statsSubTab === 'achievements' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('achievements')}
            >
              {t(`הישגים (${unlockedCount}/${stats.achievements.length})`, `Badges (${unlockedCount}/${stats.achievements.length})`)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statsSubTab === 'categories'}
              className={`tab-btn ${statsSubTab === 'categories' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('categories')}
            >
              {t('קטגוריות', 'Categories')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statsSubTab === 'history'}
              className={`tab-btn ${statsSubTab === 'history' ? 'active' : ''}`}
              onClick={() => setStatsSubTab('history')}
            >
              {t('ימים קודמים', 'History')}
            </button>
          </div>

          {statsSubTab === 'achievements' && (
            <div className="stats-achievements-grid">
              {stats.achievements.map((a, idx) => {
                const isLastOdd =
                  stats.achievements.length % 2 === 1 && idx === stats.achievements.length - 1;
                return (
                  <div
                    key={a.id}
                    className={`stats-achievement-card ${a.unlocked ? 'unlocked' : ''} ${isLastOdd ? 'span-full' : ''}`}
                  >
                    <div className="stats-achievement-head">
                      <span className="stats-achievement-title">{getAchievementCopy(a, lang).title}</span>
                      <span className={`stats-status-pill tabular ${a.unlocked ? 'ok' : ''}`}>
                        {a.unlocked ? t('הושג', 'Done') : a.progressText}
                      </span>
                    </div>
                    <p className="stats-achievement-desc">{getAchievementCopy(a, lang).description}</p>
                  </div>
                );
              })}
            </div>
          )}

          {statsSubTab === 'categories' && (
            <div className="panel stats-cat-list">
              {stats.categoryStats.map((cs) => {
                const barCls = cs.answered === 0 ? '' : cs.accuracy >= 70 ? 'good' : cs.accuracy >= 40 ? '' : 'low';
                return (
                  <div key={cs.categoryId} className="stats-cat-row">
                    <div className="stats-cat-head">
                      <span className="stats-cat-name">{getCategoryLabel(cs.categoryId, lang, cs.nameHe)}</span>
                      <span className={`stats-cat-val tabular ${cs.answered === 0 ? 'muted' : ''}`}>
                        {cs.answered > 0
                          ? `${cs.accuracy}% (${cs.correct}/${cs.answered})`
                          : t('טרם שוחק', 'Not played')}
                      </span>
                    </div>
                    <div className="daily-meter-track" style={{ height: 7, margin: '4px 0 0' }}>
                      <div className={`daily-meter-fill ${barCls}`} style={{ width: `${cs.accuracy}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {statsSubTab === 'history' && (
            <div className="stats-history-list">
              {stats.recentDays.length === 0 ? (
                <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
                  {t('עדיין אין היסטוריית ימים קודמים.', 'No past days recorded yet.')}
                </div>
              ) : (
                stats.recentDays.map((d) => (
                  <div key={d.gameDate} className="stats-history-row">
                    <span className="stats-history-date tabular" dir="ltr">
                      {formatIsraelShortDate(d.gameDate)}
                    </span>
                    <span className="stats-history-acc tabular">
                      {d.correctCount}/{d.answeredCount} {t('נכונות', 'correct')}
                    </span>
                    <span className="lb-score tabular">{d.score}</span>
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
