import { useEffect, useRef, useState } from 'react';
import { AVATAR_OPTIONS, AvatarIcon } from './Avatars';
import { api } from '../api/client';
import {
  signInWithAppleFirebase,
  signInWithGoogleFirebase,
  type FirebaseClientConfig,
} from '../lib/firebaseAuth';
import { AppleLogoIcon, CheckIcon, CopyIcon, GoogleColorIcon, PlayIcon } from './UiIcons';
import { trackEvent } from '../lib/analytics';
import type { UserProfile } from '../../shared/types';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: { sitekey: string; action: string; callback: (token: string) => void }
      ) => string;
      reset: (id: string) => void;
    };
  }
}

export function AuthModal({
  open,
  turnstileSiteKey,
  firebaseConfig,
  onClose,
  onAuthenticated,
}: {
  open: boolean;
  turnstileSiteKey: string | null;
  firebaseConfig: FirebaseClientConfig | null;
  onClose: () => void;
  onAuthenticated: (user: UserProfile, recoveryCode?: string) => void;
}) {
  const [mode, setMode] = useState<'register' | 'recover'>('register');
  const [nickname, setNickname] = useState('');
  const [avatarId, setAvatarId] = useState('owl');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [createdUser, setCreatedUser] = useState<UserProfile | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const tsRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !turnstileSiteKey) return;
    const renderWidget = () => {
      if (!tsRef.current || !window.turnstile) return;
      tsRef.current.innerHTML = '';
      widgetIdRef.current = window.turnstile.render(tsRef.current, {
        sitekey: turnstileSiteKey,
        action: mode,
        callback: (token: string) => setTurnstileToken(token),
      });
    };

    if (window.turnstile) {
      renderWidget();
      return;
    }

    const existing = document.querySelector('script[data-turnstile="1"]');
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.defer = true;
      s.dataset.turnstile = '1';
      s.onload = renderWidget;
      document.head.appendChild(s);
    }
  }, [open, turnstileSiteKey, mode]);

  if (!open) return null;

  const handleSocialSignIn = async (provider: 'google' | 'apple') => {
    setError('');
    if (!firebaseConfig) {
      setError('חיבור חברתי דרך Firebase טרם הוגדר בסביבת השרת.');
      return;
    }
    setSocialLoading(provider);
    try {
      const idToken =
        provider === 'apple'
          ? await signInWithAppleFirebase(firebaseConfig)
          : await signInWithGoogleFirebase(firebaseConfig);
      if (!idToken) {
        // Redirecting in standalone PWA mode
        return;
      }
      const res = await api.loginWithFirebaseGoogle({ idToken, avatarId });
      trackEvent(res.isNewUser ? 'sign_up' : 'login', { method: provider });
      onAuthenticated(res.user);
      onClose();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setError('חלון ההתחברות נסגר לפני השלמת התהליך.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : provider === 'apple'
              ? 'ההתחברות עם חשבון אפל נכשלה. נסה שוב.'
              : 'ההתחברות עם גוגל נכשלה. נסה שוב.'
        );
      }
    } finally {
      setSocialLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({ nickname, avatarId, turnstileToken });
        trackEvent('sign_up', { method: 'nickname' });
        setCreatedCode(res.recoveryCode);
        setCreatedUser(res.user);
      } else {
        const res = await api.recover({
          nickname,
          recoveryCode: recoveryInput,
          turnstileToken,
        });
        trackEvent('login', { method: 'recovery_code' });
        onAuthenticated(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'אירעה שגיאה');
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
      }
      setTurnstileToken(undefined);
    } finally {
      setLoading(false);
    }
  };

  if (createdCode && createdUser) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="שמירת קוד שחזור">
        <div className="modal-sheet">
          <h2 className="modal-title">הפרופיל שלך מוכן</h2>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            שמור את קוד השחזור האישי שלך. הוא מאפשר להתחבר לפרופיל ממכשיר אחר ללא מייל או מספר טלפון.
          </p>
          <div className="recovery-code-box" data-testid="recovery-code">
            {createdCode}
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(createdCode);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
              <span>{copied ? 'הקוד הועתק' : 'העתק קוד שחזור'}</span>
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              onAuthenticated(createdUser, createdCode);
              setCreatedCode(null);
              setCreatedUser(null);
              onClose();
            }}
          >
            <PlayIcon size={17} />
            <span>התחל לשחק</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'register' ? 'יצירת פרופיל שחקן' : 'שחזור פרופיל קיים'}
    >
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h2 className="modal-title" style={{ margin: 0 }}>
            {mode === 'register' ? 'כניסה והרשמה' : 'שחזור פרופיל קיים'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </div>

        {/* Google & Apple Sign-In via Firebase */}
        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className="btn btn-apple btn-block"
            onClick={() => handleSocialSignIn('apple')}
            disabled={socialLoading !== null}
            data-testid="apple-signin-btn"
          >
            <AppleLogoIcon size={19} />
            <span>{socialLoading === 'apple' ? 'מתחבר לחשבון אפל...' : 'המשך עם חשבון אפל'}</span>
          </button>

          <button
            type="button"
            className="btn btn-google btn-block"
            onClick={() => handleSocialSignIn('google')}
            disabled={socialLoading !== null}
            data-testid="google-signin-btn"
          >
            <GoogleColorIcon size={19} />
            <span>{socialLoading === 'google' ? 'מתחבר לחשבון גוגל...' : 'המשך עם חשבון גוגל'}</span>
          </button>
        </div>

        <div className="auth-divider">
          <span>או באמצעות כינוי בלבד</span>
        </div>

        <div className="tabs-row" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 12 }}>
          <button
            type="button"
            className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            שחקן חדש
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'recover' ? 'active' : ''}`}
            onClick={() => {
              setMode('recover');
              setError('');
            }}
          >
            יש לי קוד שחזור
          </button>
        </div>

        {error && <div className="alert-box error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="nickname-input">כינוי במשחק</label>
            <input
              id="nickname-input"
              className="input"
              type="text"
              minLength={2}
              maxLength={24}
              required
              autoFocus
              placeholder="לדוגמה: דניאל"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>

          {mode === 'register' ? (
            <div className="field">
              <label>בחירת דמות פרופיל</label>
              <div className="avatar-grid">
                {AVATAR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`avatar-choice ${avatarId === opt.id ? 'selected' : ''}`}
                    onClick={() => setAvatarId(opt.id)}
                  >
                    <AvatarIcon avatarId={opt.id} size={36} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="recovery-input">קוד שחזור אישי</label>
              <input
                id="recovery-input"
                className="input"
                style={{ direction: 'ltr', textAlign: 'center', fontFamily: 'monospace' }}
                type="text"
                required
                placeholder="MB-XXXX-XXXX-XXXX"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
              />
            </div>
          )}

          {turnstileSiteKey && <div ref={tsRef} style={{ marginBottom: 12 }} />}

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            <PlayIcon size={17} />
            <span>{loading ? 'טוען...' : mode === 'register' ? 'שמור והתחל לשחק' : 'שחזר פרופיל'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
