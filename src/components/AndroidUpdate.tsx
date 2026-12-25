import { useCallback, useEffect, useRef, useState } from 'react';

import { version as GAME_VERSION } from '../game-version.json';
import { reloadAndroidApp } from '../lib/android';

const currentBuild = document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/index-"]')?.getAttribute('src');

export function AndroidUpdate({ isEn }: { isEn: boolean }) {
  const [status, setStatus] = useState<'idle'|'checking'|'new'|'current'|'error'>('idle');
  const active = useRef<AbortController | null>(null);
  const check = useCallback(async (manual: boolean) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    if (manual) setStatus('checking');
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch('/game-version.json', { cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error('Unavailable');
      const latest = await res.json() as { version: string; build: string };
      if (!/^\d+\.\d+\.\d+$/.test(latest.version) || !/^\/assets\/index-[\w-]+\.js$/.test(latest.build))
        throw new Error('Invalid game version');
      const changed = latest.version !== GAME_VERSION || (currentBuild && latest.build !== currentBuild);
      if (active.current === controller)
        setStatus(changed ? 'new' : manual ? 'current' : 'idle');
    } catch {
      if (active.current === controller) setStatus(manual ? 'error' : 'idle');
    } finally {
      clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    const resume = () => { if (!document.hidden) void check(false); };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      active.current?.abort();
      active.current = null;
    };
  }, [check]);

  return (
    <div className="android-update" aria-live="polite">
      <div className="android-version">
        <span>{isEn ? 'Version' : 'גרסה'} <bdi dir="ltr">{GAME_VERSION}</bdi></span>
        {status === 'current' && <strong>{isEn ? 'Up to date' : 'המשחק מעודכן'}</strong>}
        {status === 'new' && <strong>{isEn ? 'Update available' : 'עדכון זמין'}</strong>}
        {status === 'error' && <span>{isEn ? 'Check failed' : 'לא ניתן לבדוק עדכונים'}</span>}
      </div>
      <div className="android-update-actions">
        {status === 'new' ? <>
          <button className="btn btn-primary btn-sm" onClick={() => reloadAndroidApp()}>{isEn ? 'Update now' : 'עדכון עכשיו'}</button>
          <button className="text-link-btn" onClick={() => setStatus('idle')}>{isEn ? 'Later' : 'מאוחר יותר'}</button>
        </> : status === 'error' ? <>
          <button className="text-link-btn" onClick={() => void check(true)}>{isEn ? 'Retry' : 'נסו שוב'}</button>
          <button className="text-link-btn" onClick={() => reloadAndroidApp()}>{isEn ? 'Reload game' : 'טעינה מחדש של המשחק'}</button>
        </> : (
          <button className="text-link-btn" disabled={status === 'checking'} onClick={() => void check(true)}>
            {isEn ? 'Check for game updates' : 'בדיקת עדכונים למשחק'}
          </button>
        )}
      </div>
    </div>
  );
}
