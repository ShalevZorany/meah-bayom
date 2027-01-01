import {Live} from "./components/Live";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api/client';
import { GameShareButton } from './components/ShareModal';
import { BrandMark } from './components/BrandMark';
import { AvatarIcon } from './components/Avatars';
import { AuthModal } from './components/AuthModal';
import { InfoModal, type InfoTab } from './components/InfoModal';
import { AnalyticsConsent } from './components/AnalyticsConsent';
import { InstallGuideModal } from './components/InstallGuideModal';
import { ReminderModal } from './components/ReminderModal';
import { BellIcon, HelpCircleIcon, UserPlusIcon } from './components/UiIcons';
import { type BeforeInstallPromptEvent, isStandaloneWebApp, supportsWebPush } from './lib/pwa';
import { androidView, syncNativeTheme } from './lib/android';
import { initAnalytics, markShareGameStart, play, trackEvent } from './lib/analytics';
import { useLanguage } from './lib/i18n';
import {
  clearGuestDaily,
  loadGuestDaily,
  mergeGuestState,
  saveGuestAnswer,
  saveGuestHint,
} from './lib/guestSession';
import { startQuestion, type PlayTarget } from './lib/playSession';
import { HomeView, WeekAndInstall } from './pages/HomeView';
import { PlayView } from './pages/PlayView';
import {
  type ClientQuestion,
  type DailyProgress,
  type FirebaseClientConfig,
  type UserProfile,
} from '../shared/types';

const AdminView = lazy(() => import('./pages/AdminView').then(({ AdminView }) => ({ default: AdminView })));
const LeaderboardView = lazy(() => import('./pages/LeaderboardView').then(({ LeaderboardView }) => ({ default: LeaderboardView })));
const StatsView = lazy(() => import('./pages/StatsView').then(({ StatsView }) => ({ default: StatsView })));

type RouteView = 'home' | 'play' | 'leaderboard' | 'stats' | 'profile' | 'admin';

type Board = Awaited<ReturnType<typeof api.getTodayGame>> & { rolloverAt: number };

export function App() {
  const { isEn, toggleLang } = useLanguage();
  const [route, setRoute] = useState<RouteView>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'home'
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('mb_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch { /* Storage may be disabled. */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const [firebaseConfig, setFirebaseConfig] = useState<FirebaseClientConfig | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const progress = board?.progress;
  const questions = board?.questions ?? [];
  const [playStartOrder, setPlayStartOrder] = useState(1);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const savingAnswerRef = useRef(false);
  const handleSavingChange = useCallback((saving: boolean) => {
    savingAnswerRef.current = saving;
    setSavingAnswer(saving);
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gameNotice, setGameNotice] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [challengeTrigger, setChallengeTrigger] = useState(0);
  const loadVersion = useRef(0);
  const updates = useRef<BroadcastChannel | null>(null);
  const playAfterAuth = useRef<PlayTarget | null>(null);
  const [infoModalTab, setInfoModalTab] = useState<InfoTab | null>(() => {
    const p = window.location.pathname;
    if (p === '/privacy') return 'privacy';
    if (p === '/rules') return 'rules';
    if (p === '/how-to-play') return 'how';
    return null;
  });
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [installGuide, setInstallGuide] = useState<'ios' | 'android' | 'auto' | null>(null);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [reminderActive, setReminderActive] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('mb_theme', theme); } catch { /* Use the in-memory preference. */ }
    const meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#111822' : '#FAF8F3');
    }
    syncNativeTheme(theme === 'dark');
  }, [theme]);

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

  const loadData = useCallback(async (requestedRound: PlayTarget | null = null) => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError('');
    try {
      let isLinking = false;
      let hasPendingRedirect = false;
      try {
        isLinking = localStorage.getItem('mb_link_provider') !== null;
        hasPendingRedirect = sessionStorage.getItem('mb_fb_redirect') === '1';
      } catch { /* storage unavailable */ }

      let meRes: Awaited<ReturnType<typeof api.getMe>>;
      let gameRes: Awaited<ReturnType<typeof api.getTodayGame>> | null = null;

      if (!isLinking && !hasPendingRedirect) {
        [meRes, gameRes] = await Promise.all([api.getMe(), api.getTodayGame()]);
      } else {
        meRes = await api.getMe();
      }
      if (version !== loadVersion.current) return;
      setFirebaseConfig(meRes.firebaseConfig);
      setTurnstileSiteKey(meRes.turnstileSiteKey);

      let currentUser = meRes.user;
      if (meRes.firebaseConfig && (isLinking || hasPendingRedirect)) {
        try { sessionStorage.removeItem('mb_fb_redirect'); } catch { /* storage unavailable */ }
        const { checkFirebaseRedirectToken } = await import('./lib/firebaseAuth');
        const token = await checkFirebaseRedirectToken(meRes.firebaseConfig, isLinking);
        if (version !== loadVersion.current) return;
        if (token) {
          try { localStorage.removeItem('mb_link_provider'); } catch { /* storage unavailable */ }
          if (isLinking && currentUser) {
            currentUser = (await api.linkGoogle({ idToken: token })).user;
          } else if (!currentUser) {
            const login = await api.loginWithFirebaseGoogle({ idToken: token });
            currentUser = login.user;
            initAnalytics(meRes.gaMeasurementId, currentUser);
            trackEvent(login.isNewUser ? 'sign_up' : 'login', { method: 'google' });
          }
        }
      }
      if (version !== loadVersion.current) return;
      initAnalytics(meRes.gaMeasurementId, currentUser);
      setUser(currentUser);
      const owner = currentUser?.id ?? null;
      setBoard(prev => prev?.playerId === owner ? prev : null);
      if (!gameRes) {
        gameRes = await api.getTodayGame();
        if (version !== loadVersion.current) return;
      }
      if (gameRes.playerId !== owner) {
        setUser(null);
        throw new Error('הפרופיל הפעיל השתנה. יש לטעון את המשחק מחדש.');
      }
      const hydratedGame =
        owner === null
          ? mergeGuestState(gameRes, loadGuestDaily(gameRes.progress.gameDate))
          : gameRes;
      const snapshot = { ...hydratedGame, rolloverAt: Date.now() + hydratedGame.progress.msUntilMidnight };
      setBoard(snapshot);
      if (requestedRound !== null && currentUser) {
        setPlayStartOrder(startQuestion(gameRes.questions, requestedRound).order);
        setRoute('play');
      }
    } catch (err) {
      if (version !== loadVersion.current) return;
      // Only keep this tab's in-memory board during a temporary outage, never after
      // a player switch, an access error or the server's midnight deadline.
      if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
        const now = Date.now();
        setBoard(prev => prev && prev.rolloverAt > now ? prev : null);
      } else {
        setBoard(null);
      }
      setError(err instanceof Error ? err.message : 'שגיאה בטעינת נתוני המשחק');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (route === 'home') void loadData();
    if (route === 'play') { play('daily'); return () => play(); }
  }, [route, loadData]);

  useEffect(() => {
    trackEvent('screen_view', { screen_name: route });
    if (route !== 'home') {
      setGameNotice('');
      setMenuOpen(false);
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuRef.current?.querySelector<HTMLButtonElement>('[data-testid="home-menu"]')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Tabs exchange only change notices. The saved answers always come from the server.
  const playerId = user?.id ?? null;
  const gameDate = progress?.gameDate;
  // Expire an open question at the same server-provided deadline as the board.
  const rolloverAt = board?.rolloverAt;
  useEffect(() => {
    if (!rolloverAt || route !== 'play' || savingAnswer) return;
    const rollover = () => {
      if (Date.now() < rolloverAt) return;
      setBoard(null);
      setRoute('home');
    };
    const timer = window.setTimeout(rollover, Math.max(0, rolloverAt - Date.now()) + 10);
    document.addEventListener('visibilitychange', rollover);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', rollover);
    };
  }, [route, rolloverAt, savingAnswer]);

  const isAdmin = route === 'admin';
  const refreshProgress = useCallback(async () => {
    if (!gameDate || !playerId || savingAnswerRef.current) return;
    const version = loadVersion.current;
    try {
      const game = await api.getTodayGame();
      if (version !== loadVersion.current || savingAnswerRef.current) return;
      if (game.playerId !== playerId || game.progress.gameDate !== gameDate) {
        window.location.reload();
        return;
      }
      const snapshot = { ...game, rolloverAt: Date.now() + game.progress.msUntilMidnight };
      setBoard(snapshot);
      setError('');
    } catch {
      // Keep the active question and the retry controls usable during a network failure.
    }
  }, [playerId, gameDate]);

  useEffect(() => {
    const reconnect = () => {
      if (route === 'home') void loadData();
      else if (route === 'play') void refreshProgress();
    };
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [route, loadData, refreshProgress]);

  useEffect(() => {
    if (isAdmin) return;
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('meah-bayom-game') : null;
    updates.current = channel;
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (data === 'session') window.location.reload();
        else if (data === 'answer') void refreshProgress();
      };
    }
    const onVisible = () => {
      if (!document.hidden) void refreshProgress();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      channel?.close();
      updates.current = null;
    };
  }, [isAdmin, refreshProgress]);

  const openAuth = (round: PlayTarget | null = null) => {
    playAfterAuth.current = round;
    setAuthModalOpen(true);
  };

  const handleStartPlay = (target: PlayTarget) => {
    markShareGameStart();
    setGameNotice('');
    // Ignore an earlier home refresh that could overwrite the next submission.
    ++loadVersion.current;
    setLoading(false);
    const startOrder = startQuestion(questions, target).order;
    setPlayStartOrder(startOrder);
    setRoute('play');
  };

  const handleGuestHintApplied = (order: number, visible: number[]) => {
    setBoard(prev => {
      if (!prev || prev.playerId !== null || prev.progress.gameDate !== gameDate) return prev;
      const target = prev.questions.find(q => q.order === order);
      if (!target) return prev;
      saveGuestHint(prev.progress.gameDate, order, target.id, visible);
      return {
        ...prev,
        questions: prev.questions.map(q => q.order === order ? { ...q, hint: 'half' } : q),
      };
    });
  };

  const handleQuestionAnswered = (
    order: number,
    patch: Partial<ClientQuestion>,
    nextProgress: Partial<DailyProgress>
  ) => {
    setBoard(prev => {
      if (!prev || prev.progress.gameDate !== gameDate) return prev;
      if (user && prev.playerId !== playerId) return prev;
      const nextQuestions = prev.questions.map(q => q.order === order ? { ...q, ...patch } : q);
      if (!user && prev.playerId === null) {
        const answeredQ = nextQuestions.find(q => q.order === order);
        if (answeredQ && answeredQ.answered && answeredQ.correctIndex !== undefined) {
          saveGuestAnswer(
            prev.progress.gameDate,
            order,
            {
              questionId: answeredQ.id,
              version: answeredQ.version,
              selectedIndex: answeredQ.timedOut ? undefined : answeredQ.selectedIndex,
              timedOut: Boolean(answeredQ.timedOut),
              isCorrect: Boolean(answeredQ.isCorrect),
              correctIndex: answeredQ.correctIndex,
              explanation: answeredQ.explanation ?? '',
              sourceName: answeredQ.sourceName ?? '',
              sourceUrl: answeredQ.sourceUrl,
              explanationEn: answeredQ.explanationEn,
              sourceNameEn: answeredQ.sourceNameEn,
              hint: answeredQ.hint,
            },
            nextQuestions.length
          );
        }
      }
      return {
        ...prev,
        questions: nextQuestions,
        progress: prev.progress.answeredCount <= (nextProgress.answeredCount ?? 0)
          ? { ...prev.progress, ...nextProgress } : prev.progress,
      };
    });
    if (user) {
      updates.current?.postMessage('answer');
      if (nextProgress.answeredCount !== questions.filter(q => q.answered).length + 1) {
        void refreshProgress();
      }
    }
  };

  if (route === 'admin') {
    return (
      <div className="app-shell no-bottom-nav admin-shell">
        <Suspense fallback={<p role="status">טוען את מסך הניהול...</p>}>
          <AdminView
            onExitAdmin={() => {
              window.history.pushState({}, '', '/');
              setRoute('home');
            }}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={`app-shell ${route === 'home' ? 'web-home' : ''} ${route === 'play' ? 'no-bottom-nav play-shell' : ''}`}>
      {!isOnline && (
        <div className="banner-offline" role="status">
          {isEn
            ? 'You are currently offline. Reconnect to save answers.'
            : 'אין חיבור לאינטרנט. כדי לשמור תשובות יש להתחבר מחדש.'}
        </div>
      )}

      {route !== 'play' && (
      <header className="top-header" inert={!progress || savingAnswer}>
        <div className="container top-header-inner">
          <button
            type="button"
            className="brand-home"
            onClick={() => setRoute('home')}
            aria-label={isEn ? 'Back to home' : 'חזרה לדף הבית'}
          >
            <BrandMark compact />
          </button>

          {route === 'home' ? <div className="header-actions daily-tools">
            <button
              type="button"
              className="daily-help"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label={
                theme === 'light'
                  ? isEn ? 'Switch to dark mode' : 'מעבר למצב כהה'
                  : isEn ? 'Switch to light mode' : 'מעבר למצב בהיר'
              }
              title={
                theme === 'light'
                  ? isEn ? 'Dark mode' : 'מצב כהה'
                  : isEn ? 'Light mode' : 'מצב בהיר'
              }
              data-testid="header-theme-btn"
            >
              {theme === 'light' ? (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
                </svg>
              ) : (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              )}
            </button>
            <button className="daily-help" onClick={()=>setInfoModalTab('how')}
              aria-label={isEn?'How to play':'איך משחקים'} data-testid="header-info-btn"><HelpCircleIcon size={22}/></button>
            <div className="daily-menu" ref={menuRef}>
              <button
                type="button"
                className="daily-menu-trigger"
                aria-label={isEn ? 'Menu' : 'תפריט'}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                data-testid="home-menu"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
              </button>
              <div className="daily-menu-list" role="menu" hidden={!menuOpen}>
                <button
                  type="button"
                  role="menuitem"
                  data-testid={user ? 'header-profile-btn' : 'header-login-btn'}
                  onClick={() => {
                    setMenuOpen(false);
                    if (user) setRoute('profile');
                    else openAuth();
                  }}
                >
                  {user ? user.nickname : isEn ? 'Sign in' : 'כניסה'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-reminder-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    setReminderModalOpen(true);
                  }}
                >
                  {isEn ? 'Daily reminder' : 'תזכורת יומית'}{reminderActive && ' ✓'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-lang-btn"
                  onClick={() => {
                    setMenuOpen(false);
                    toggleLang();
                  }}
                >
                  {isEn ? 'עברית' : 'English'}
                </button>
                <GameShareButton menuItem onAfterShare={() => setMenuOpen(false)} />
              </div>
            </div>
          </div> : (
          <div className="header-actions">
            <GameShareButton />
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
                aria-label={isEn ? 'Open profile' : 'פתיחת פרופיל'}
                onClick={() => setRoute('profile')}
                data-testid="header-profile-btn"
              >
                <AvatarIcon avatarId={user.avatarId} size={26} />
                <span className="profile-pill-name">{user.nickname}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm header-login"
                aria-label={isEn ? 'Sign in' : 'כניסה'}
                onClick={() => openAuth()}
                data-testid="header-login-btn"
              >
                <UserPlusIcon size={16} />
                <span>{isEn ? 'Sign in' : 'כניסה'}</span>
              </button>
            )}
          </div>
          )}
        </div>
      </header>
      )}


      {loading && !progress ? (
        <main className="container" style={{ paddingTop: 24 }}>
          <div className="panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
            {isEn ? "Loading today's game..." : 'טוען את המשחק היומי...'}
          </div>
        </main>
      ) : error && !progress ? (
        <main className="container" style={{ paddingTop: 24 }}>
          <div className="panel" style={{ textAlign: 'center' }}>
            <div className="alert-box error">{error}</div>
            <button type="button" className="btn btn-primary" onClick={() => loadData()}>
              {isEn ? 'Try again' : 'נסה שוב'}
            </button>
          </div>
        </main>
      ) : (
        <>
          {route === 'home' && board && (
            <HomeView

              user={user}
              progress={board.progress}
              rolloverAt={board.rolloverAt}
              questions={questions}
              notice={gameNotice}
              onDismissNotice={() => setGameNotice('')}
              onRetrySync={error && isOnline ? () => void loadData() : undefined}
              onStartPlay={handleStartPlay}
              onMidnightRollover={loadData}
            />
          )}

          {route === 'play' && progress && (
            <PlayView
              key={`${user?.id ?? 'guest'}:${progress.gameDate}`}
              playerId={user?.id ?? 'guest'}
              isGuest={!user}
              rolloverAt={board?.rolloverAt ?? Date.now() + progress.msUntilMidnight}
              onSavingChange={handleSavingChange}
              progress={progress}
              questions={questions}
              initialOrder={playStartOrder}
              onBackHome={() => setRoute('home')}
              onGuestHintApplied={handleGuestHintApplied}
              onQuestionAnswered={handleQuestionAnswered}
              onChallengeFriend={() => setChallengeTrigger((c) => c + 1)}
              onRequestAuth={() => openAuth(null)}
              onOpenReminder={() => setReminderModalOpen(true)}
              onOpenInstallGuide={(platform) => setInstallGuide(platform)}
              onGuestProfileSaved={(savedUser) => {
                clearGuestDaily(progress.gameDate);
                setRoute('home');
                setUser(savedUser);
                void loadData();
              }}
              onGameChanged={(message, code) => {
                setGameNotice(code === 'ROUND_LOCKED' ? '' : message);
                setBoard(null);
                setRoute('home');
              }}
            />
          )}

          {route === 'leaderboard' && (
            <Suspense fallback={<main className="container" style={{ paddingTop: 24 }}><div className="panel" role="status" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>טוען...</div></main>}>
              <LeaderboardView key={`${playerId}:${progress?.answeredCount}`} />
            </Suspense>
          )}

          {(route === 'stats' || route === 'profile') && (
            <Suspense fallback={<main className="container" style={{ paddingTop: 24 }}><div className="panel" role="status" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>טוען...</div></main>}>
              <StatsView
                key={route === 'stats' ? progress?.answeredCount : 'profile'}
                user={user}
                tab={route}
                firebaseConfig={firebaseConfig}
                onOpenAuth={() => openAuth()}
                onOpenInstallGuide={androidView || isStandaloneWebApp() ? undefined : () => setInstallGuide('auto')}
                onOpenReminder={() => setReminderModalOpen(true)}
                onUserUpdated={(u) => setUser(u)}
                onLoggedOut={() => {
                  updates.current?.postMessage('session');
                  setUser(null);
                  setBoard(null);
                  setRoute('home');
                }}
              />
            </Suspense>
          )}
        </>
      )}

      <Live home={route==="home"} id={playerId} en={isEn} login={()=>setAuthModalOpen(true)} challengeTrigger={challengeTrigger} />
      {route === 'home' && board && <WeekAndInstall progress={board.progress} openGuide={setInstallGuide} />}
      {route !== 'play' && (
        <nav className="bottom-nav" inert={!progress} aria-label={isEn ? 'Main navigation' : 'ניווט ראשי'}>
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

      {authModalOpen && (
        <AuthModal
          open
          turnstileSiteKey={turnstileSiteKey}
          firebaseConfig={firebaseConfig}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={(u) => {
            updates.current?.postMessage('session');
            setUser(u);
            setBoard(null);
            void loadData(playAfterAuth.current);
          }}
        />
      )}

      <AnalyticsConsent />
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
        key={installGuide}
        open={installGuide !== null}
        initialTab={installGuide === 'auto' || !installGuide ? undefined : installGuide}
        deferredPrompt={deferredPrompt}
        onClearDeferredPrompt={() => setDeferredPrompt(null)}
        onClose={() => setInstallGuide(null)}
      />

      <ReminderModal
        open={reminderModalOpen}
        onClose={() => setReminderModalOpen(false)}
        onOpenInstallGuide={() => setInstallGuide('auto')}
        onStatusChanged={setReminderActive}
      />
    </div>
  );
}
