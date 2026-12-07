import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

function getFirebaseApp(config: FirebaseClientConfig): FirebaseApp {
  const existing = getApps();
  if (existing.length > 0) return existing[0];
  return initializeApp(config);
}

/**
 * Initiates Google Sign-In via Firebase Authentication.
 * Uses popup on desktop/mobile browsers and falls back to redirect when popups are blocked
 * (for example inside iOS standalone Home Screen WebApps).
 */
export async function signInWithGoogleFirebase(
  config: FirebaseClientConfig
): Promise<string | null> {
  const app = getFirebaseApp(config);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  if (isStandalone) {
    await signInWithRedirect(auth, provider);
    return null;
  }

  try {
    const cred = await signInWithPopup(auth, provider);
    return await cred.user.getIdToken();
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/**
 * Initiates Sign in with Apple via Firebase Authentication.
 */
export async function signInWithAppleFirebase(
  config: FirebaseClientConfig
): Promise<string | null> {
  const app = getFirebaseApp(config);
  const auth = getAuth(app);
  const provider = new OAuthProvider('apple.com');
  provider.addScope('name');
  provider.setCustomParameters({ locale: 'he' });

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  if (isStandalone) {
    await signInWithRedirect(auth, provider);
    return null;
  }

  try {
    const cred = await signInWithPopup(auth, provider);
    return await cred.user.getIdToken();
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/**
 * Completes a pending Firebase redirect sign-in (used after returning from Google OAuth in PWA mode).
 */
export async function checkFirebaseRedirectToken(
  config: FirebaseClientConfig
): Promise<string | null> {
  try {
    const app = getFirebaseApp(config);
    const auth = getAuth(app);
    const result = await getRedirectResult(auth);
    if (result?.user) {
      return await result.user.getIdToken();
    }
    return null;
  } catch {
    return null;
  }
}
