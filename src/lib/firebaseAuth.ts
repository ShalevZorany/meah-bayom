import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';

import type { FirebaseClientConfig } from '../../shared/types';

function getFirebaseApp(config: FirebaseClientConfig): FirebaseApp {
  const existing = getApps();
  if (existing.length > 0) return existing[0];
  return initializeApp(config);
}

/**
 * Initiates Google Sign-In via Firebase Authentication.
 * Always tries signInWithPopup FIRST (which works cleanly on iOS Safari & iOS standalone WebApp
 * without hitting cross-origin ITP redirect storage partitioning), falling back to redirect
 * only if popups are explicitly blocked.
 */
export async function signInWithGoogleFirebase(
  config: FirebaseClientConfig
): Promise<string | null> {
  const app = getFirebaseApp(config);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    return await cred.user.getIdToken(true);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try { sessionStorage.setItem('mb_fb_redirect', '1'); } catch { /* storage unavailable */ }
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/**
 * Initiates Sign in with Apple via Firebase Authentication.
 * Always tries signInWithPopup FIRST (avoiding iOS Safari ITP redirect drop),
 * falling back to redirect only if popups are explicitly blocked.
 */
export async function signInWithAppleFirebase(
  config: FirebaseClientConfig
): Promise<string | null> {
  const app = getFirebaseApp(config);
  const auth = getAuth(app);
  const provider = new OAuthProvider('apple.com');
  provider.addScope('name');
  provider.setCustomParameters({ locale: 'he' });

  try {
    const cred = await signInWithPopup(auth, provider);
    return await cred.user.getIdToken(true);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try { sessionStorage.setItem('mb_fb_redirect', '1'); } catch { /* storage unavailable */ }
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/**
 * Completes a pending Firebase redirect sign-in or account-link.
 * Checks getRedirectResult first and falls back to auth.currentUser if a pending link flag exists.
 */
export async function checkFirebaseRedirectToken(
  config: FirebaseClientConfig,
  hasPendingLink: boolean
): Promise<string | null> {
  try {
    const app = getFirebaseApp(config);
    const auth = getAuth(app);
    const result = await getRedirectResult(auth);
    if (result?.user) {
      return await result.user.getIdToken(true);
    }
    if (hasPendingLink) {
      await auth.authStateReady();
      if (auth.currentUser) {
        return await auth.currentUser.getIdToken(true);
      }
    }
    return null;
  } catch {
    return null;
  }
}
