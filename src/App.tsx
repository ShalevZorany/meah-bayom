import { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { BrandMark } from './components/BrandMark';
import { AvatarIcon } from './components/Avatars';
import { AuthModal } from './components/AuthModal';
import { InfoModal, type InfoTab } from './components/InfoModal';
import { InstallGuideModal } from './components/InstallGuideModal';
import { ReminderModal } from './components/ReminderModal';
import { BellIcon, HelpCircleIcon, UserPlusIcon } from './components/UiIcons';
import { type BeforeInstallPromptEvent, detectMobilePlatform, isStandaloneWebApp, supportsWebPush } from './lib/pwa';
import {
  checkFirebaseRedirectToken,
  type FirebaseClientConfig,
} from './lib/firebaseAuth';
import { initAnalytics, trackEvent } from './lib/analytics';
import { useLanguage } from './lib/i18n';
import { HomeView } from './pages/HomeView';
import { PlayView } from './pages/PlayView';
import { LeaderboardView } from './pages/LeaderboardView';
import { StatsView } from './pages/StatsView';
import { AdminView } from './pages/AdminView';
import {
  QUESTIONS_PER_ROUND,
  type ClientQuestion,
  type DailyProgress,
  type UserProfile,
} from '../shared/types';

type RouteView = 'home' | 'play' | 'leaderboard' | 'stats' | 'profile' | 'admin';

export function App() {
  const { isEn, toggleLang } = useLanguage();
  const [route, setRoute] = useState<RouteView>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'home'
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('mb_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const [user, setUser] = useState<UserProfile | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [firebaseConfig, setFirebaseConfig] = useState<FirebaseClientConfig | null>(null);
  const [progress, setProgress] = useState<DailyProgress | null>(null);
  const [questions, setQuestions] = useState<ClientQuestion[]>([]);
  const [playStartOrder, setPlayStartOrder] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [infoModalTab, setInfoModalTab] = useState<InfoTab | null>(() => {
    const p = window.location.pathname;
    if (p === '/privacy') return 'privacy';
    if (p === '/rules') return 'rules';
    if (p === '/how-to-play') return 'how';
    return null;
  });
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [reminderActive, setReminderActive] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mb_theme', theme);
    const meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#111822' : '#FAF8F3');
    }
  }, [theme]);

  useEffect(() => {
    const standalone = isStandaloneWebApp();
    document.documentElement.setAttribute('data-display', standalone ? 'standalone' : 'browser');
    if (!standalone) return;

    const updateHeight = () => {
      const isIos = detectMobilePlatform() === 'ios';
      const isLandscape = window.innerWidth > window.innerHeight;
      const screenH = isLandscape
        ? Math.min(window.screen.width, window.screen.height)
        : Math.max(window.screen.width, window.screen.height);
      const h = isIos ? Math.max(window.innerHeight, screenH) : window.innerHeight;
      document.documentElement.style.setProperty('--standalone-height', `${h}px`);
    };

    updateHeight();
    window.addEventListener('resize', updateHeight);
    window.addEventListener('orientationchange', updateHeight);
    return () => {
      window.removeEventListener('resize', updateHeight);
      window.removeEventListener('orientationchange', updateHeight);
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !supportsWebPush()) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!sub) return;
        return api.getNotificationStatus(sub.endpoint).then((st) => setReminderActive(st.enabled));
      })
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [meRes, gameRes] = await Promise.all([api.getMe(), api.getTodayGame()]);
      setUser(meRes.user);
      setTurnstileSiteKey(meRes.turnstileSiteKey);
      setFirebaseConfig(meRes.firebaseConfig);
      if (meRes.gaMeasurementId) {
        initAnalytics(meRes.gaMeasurementId);
      }
      setProgress(gameRes.progress);
      setQuestions(gameRes.questions);

      // Complete pending Firebase redirect (either login or linking existing account)
      if (meRes.firebaseConfig) {
        const isLinking = localStorage.getItem('mb_link_provider') !== null;
        const redirectToken = await checkFirebaseRedirectToken(meRes.firebaseConfig, isLinking);
        if (redirectToken) {
          localStorage.removeItem('mb_link_provider');
          if (isLinking && meRes.user) {
            const linkRes = await api.linkGoogle({ idToken: redirectToken });
            setUser(linkRes.user);
          } else if (!meRes.user) {
            const authRes = await api.loginWithFirebaseGoogle({ idToken: redirectToken });
            setUser(authRes.user);
            const refreshed = await api.getTodayGame();
            setProgress(refreshed.progress);
            setQuestions(refreshed.questions);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בטעינת נתוני המשחק');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (route !== 'admin') {
      loadData();
    } else {
      setLoading(false);
    }
  }, [route, loadData]);

  useEffect(() => {
    trackEvent('screen_view', { screen_name: route });
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route]);

  const handleStartPlay = () => {
    const firstUnanswered = questions.find((q) => !q.answered);
    const startOrder = firstUnanswered ? firstUnanswered.order : 1;
    setPlayStartOrder(startOrder);
    trackEvent('game_start', { start_order: startOrder });
    setRoute('play');
  };

  const handleOpenRound = (roundNum: number) => {
    const start = (roundNum - 1) * QUESTIONS_PER_ROUND + 1;
    const end = roundNum * QUESTIONS_PER_ROUND;
    const firstUnansweredInRound = questions.find(
      (q) => q.order >= start && q.order <= end && !q.answered
    );
    setPlayStartOrder(firstUnansweredInRound ? firstUnansweredInRound.order : start);
    setRoute('play');
  };

  const handleQuestionAnswered = (
    order: number,
    patch: Partial<ClientQuestion>,
    nextProgress: Partial<DailyProgress>
  ) => {
    setQuestions((prev) =>
      prev.map((q) => (q.order === order ? { ...q, ...patch } : q))
    );
    setProgress((prev) => (prev ? { ...prev, ...nextProgress } : prev));
  };

  if (route === 'admin') {
    return (
      <div className="app-shell no-bottom-nav admin-shell">
        <AdminView
          onExitAdmin={() => {
            window.history.pushState({}, '', '/');
            setRoute('home');
          }}
        />
      </div>
    );
  }

  return (
    <div className={`app-shell ${route === 'play' ? 'no-bottom-nav' : ''}`}>
      {!isOnline && (
        <div className="banner-offline" role="status">
          {isEn
            ? 'You are currently offline. Your progress will sync automatically once reconnected.'
            : 'אין חיבור לאינטרנט כרגע. המשחק יסתנכרן אוטומטית כשהחיבור יחזור.'}
        </div>
      )}

      <header className="top-header">
        <div className="container top-header-inner">
          <button
            type="button"
            style={{ background: 'none', border: 'none', padding: 0, textAlign: 'start' }}
            onClick={() => setRoute('home')}
            aria-label={isEn ? 'Back to home' : 'חזרה לדף הבית'}
          >
            <BrandMark compact={route === 'play'} />
          </button>

          <div className="header-actions">
            {route === 'home' && (
              <button
                type="button"
                className="icon-btn lang-btn"
                onClick={toggleLang}
                aria-label={isEn ? 'החלף שפה לעברית' : 'Switch language to English'}
                title={isEn ? 'החלף לעברית' : 'Switch to English'}
                data-testid="header-lang-btn"
              >
                {isEn ? 'עב' : 'EN'}
              </button>
            )}

            <button
              type="button"
              className="icon-btn bell-btn"
              onClick={() => setReminderModalOpen(true)}
              aria-label={isEn ? 'Daily reminder' : 'התראת תזכורת יומית'}
              title={isEn ? 'Daily reminder' : 'התראת תזכורת יומית'}
              data-testid="header-reminder-btn"
            >
              <BellIcon size={19} />
              {reminderActive && <span className="bell-dot" aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setInfoModalTab('how')}
              aria-label={isEn ? 'How to play, rules & privacy' : 'איך לשחק, חוקים ופרטיות'}
              title={isEn ? 'How to play, rules & privacy' : 'איך לשחק, חוקים ופרטיות'}
              data-testid="header-info-btn"
            >
              <HelpCircleIcon size={19} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label={
                theme === 'light'
                  ? isEn
                    ? 'Switch to dark mode'
                    : 'מעבר למצב כהה'
                  : isEn
                    ? 'Switch to light mode'
                    : 'מעבר למצב בהיר'
              }
              title={
                theme === 'light'
                  ? isEn
                    ? 'Dark mode'
                    : 'מצב כהה'
                  : isEn
                    ? 'Light mode'
                    : 'מצב בהיר'
              }
            >
              {theme === 'light' ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              )}
            </button>

            {user ? (
              <button
                type="button"
                className="profile-pill"
                onClick={() => setRoute('profile')}
                data-testid="header-profile-btn"
              >
                <AvatarIcon avatarId={user.avatarId} size={26} />
                <span className="profile-pill-name">{user.nickname}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAuthModalOpen(true)}
                data-testid="header-login-btn"
              >
                <UserPlusIcon size={16} />
                <span>{isEn ? 'Sign in' : 'כניסה'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {loading && !progress ? (
        <main className="container" style={{ paddingTop: 24 }}>
          <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
            {isEn ? "Loading today's 100 questions..." : 'טוען את 100 השאלות של היום...'}
          </div>
        </main>
      ) : error && !progress ? (
        <main className="container" style={{ paddingTop: 24 }}>
          <div className="panel" style={{ textAlign: 'center' }}>
            <div className="alert-box error">{error}</div>
            <button type="button" className="btn btn-primary" onClick={loadData}>
              {isEn ? 'Try again' : 'נסה שוב'}
            </button>
          </div>
        </main>
      ) : (
        <>
          {route === 'home' && progress && (
            <HomeView
              user={user}
              progress={progress}
              questions={questions}
              onStartPlay={handleStartPlay}
              onOpenRound={handleOpenRound}
              onOpenLeaderboard={() => setRoute('leaderboard')}
              onOpenAuth={() => setAuthModalOpen(true)}
              onOpenInstallGuide={() => setInstallGuideOpen(true)}
              onOpenReminder={() => setReminderModalOpen(true)}
              showInstallBanner={!isStandaloneWebApp()}
              onMidnightRollover={loadData}
            />
          )}

          {route === 'play' && progress && (
            <PlayView
              progress={progress}
              questions={questions}
              initialOrder={playStartOrder}
              onBackHome={() => setRoute('home')}
              onQuestionAnswered={handleQuestionAnswered}
              onDayRolledOver={() => {
                setRoute('home');
                loadData();
              }}
            />
          )}

          {route === 'leaderboard' && <LeaderboardView />}

          {(route === 'stats' || route === 'profile') && (
            <StatsView
              user={user}
              tab={route}
              firebaseConfig={firebaseConfig}
              onOpenAuth={() => setAuthModalOpen(true)}
              onOpenInstallGuide={() => setInstallGuideOpen(true)}
              onOpenReminder={() => setReminderModalOpen(true)}
              onUserUpdated={(u) => setUser(u)}
              onLoggedOut={() => {
                setUser(null);
                setRoute('home');
                loadData();
              }}
            />
          )}
        </>
      )}

      {route !== 'play' && (
        <nav className="bottom-nav" aria-label={isEn ? 'Main navigation' : 'ניווט ראשי'}>
          <div className="bottom-nav-inner">
            <button
              type="button"
              className={`nav-item ${route === 'home' ? 'active' : ''}`}
              onClick={() => setRoute('home')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span>{isEn ? 'Play' : 'המשחק'}</span>
            </button>
            <button
              type="button"
              className={`nav-item ${route === 'leaderboard' ? 'active' : ''}`}
              onClick={() => setRoute('leaderboard')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4Z" />
              </svg>
              <span>{isEn ? 'Leaders' : 'מובילים'}</span>
            </button>
            <button
              type="button"
              className={`nav-item ${route === 'stats' ? 'active' : ''}`}
              onClick={() => setRoute('stats')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M4 20h16M7 16v-5M12 16V7M17 16v-8" strokeLinecap="round" />
              </svg>
              <span>{isEn ? 'Stats' : 'סטטיסטיקה'}</span>
            </button>
            <button
              type="button"
              className={`nav-item ${route === 'profile' ? 'active' : ''}`}
              onClick={() => setRoute('profile')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="8" r="4" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
              <span>{isEn ? 'Profile' : 'פרופיל'}</span>
            </button>
          </div>
        </nav>
      )}

      <AuthModal
        open={authModalOpen}
        turnstileSiteKey={turnstileSiteKey}
        firebaseConfig={firebaseConfig}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          loadData();
        }}
      />

      <InfoModal
        open={infoModalTab !== null}
        initialTab={infoModalTab ?? 'how'}
        onClose={() => {
          setInfoModalTab(null);
          if (['/privacy', '/rules', '/how-to-play'].includes(window.location.pathname)) {
            window.history.replaceState({}, '', '/');
          }
        }}
      />

      <InstallGuideModal
        open={installGuideOpen}
        deferredPrompt={deferredPrompt}
        onClearDeferredPrompt={() => setDeferredPrompt(null)}
        onClose={() => setInstallGuideOpen(false)}
      />

      <ReminderModal
        open={reminderModalOpen}
        onClose={() => setReminderModalOpen(false)}
        onOpenInstallGuide={() => setInstallGuideOpen(true)}
        onStatusChanged={setReminderActive}
      />
    </div>
  );
}
