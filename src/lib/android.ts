import { isStandaloneWebApp } from './pwa';

interface MeahAndroidBridge {
  haptic?: (type: 'light' | 'medium' | 'success' | 'error') => void;
  setTheme?: (dark: boolean) => void;
  share?: (title: string, text: string, url: string) => void;
  copyText?: (text: string) => void;
  reload?: () => void;
  getVersion?: () => string;
}

declare global {
  interface Window {
    MeahAndroid?: MeahAndroidBridge;
  }
}

export const isNativeAndroid = typeof window !== 'undefined' && Boolean(window.MeahAndroid);

// The launch URL is public. A normal browser tab using it is not an APK launch.
const fromPackage = /^android-app:\/\/il\.meahbayom\.game(?:\/|$)/.test(document.referrer);
export const androidView = isNativeAndroid || new URLSearchParams(location.search).get('android') === '1' || fromPackage;
export const apkLaunch = isNativeAndroid || fromPackage || (androidView && /Android/i.test(navigator.userAgent)
  && (isStandaloneWebApp() || window.matchMedia('(display-mode: fullscreen)').matches));

export function syncNativeTheme(dark: boolean) {
  try {
    window.MeahAndroid?.setTheme?.(dark);
  } catch { /* Ignore in non-native contexts. */ }
}

export function nativeHaptic(type: 'light' | 'medium' | 'success' | 'error' = 'light') {
  try {
    window.MeahAndroid?.haptic?.(type);
  } catch { /* Ignore in non-native contexts. */ }
}

export function reloadAndroidApp() {
  if (window.MeahAndroid?.reload) {
    window.MeahAndroid.reload();
    return;
  }
  location.reload();
}
