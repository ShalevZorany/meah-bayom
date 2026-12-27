import { BRAND } from '../config/brand';
import { androidView } from '../lib/android';
import { useLanguage } from '../lib/i18n';
import { detectMobilePlatform, isStandaloneWebApp } from '../lib/pwa';
import { Modal } from './Modal';
import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import {
  buildShareChannelUrl,
  buildShareUrl,
  buildSocialShareText,
  getDailyRank,
  type ShareParams,
} from '../../shared/gameLogic';
import { CheckIcon, CopyIcon, ShareIcon } from './UiIcons';
import { trackEvent } from '../lib/analytics';
import { generateStoryImageBlob, shareOrDownloadStoryImage } from '../lib/storyImage';

type DirectChannel = 'whatsapp' | 'telegram' | 'x' | 'facebook';

const CHANNELS: Array<{ id: DirectChannel; labelHe: string; labelEn: string; color: string }> = [
  { id: 'whatsapp', labelHe: 'WhatsApp', labelEn: 'WhatsApp', color: '#1F9D55' },
  { id: 'telegram', labelHe: 'Telegram', labelEn: 'Telegram', color: '#229ED9' },
  { id: 'x', labelHe: 'X', labelEn: 'X', color: '#1D2733' },
  { id: 'facebook', labelHe: 'Facebook', labelEn: 'Facebook', color: '#1877F2' },
];

export function ShareModal({
  open,
  params,
  customText,
  customUrl,
  mode = 'daily',
  onClose,
}: {
  open: boolean;
  params: ShareParams;
  customText?: string;
  customUrl?: string;
  mode?: 'daily' | 'challenge';
  onClose: () => void;
}) {
  const { isEn, lang } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [storyStatus, setStoryStatus] = useState<'idle' | 'busy' | 'shared' | 'downloaded' | 'error'>('idle');
  const [storyPreviewUrl, setStoryPreviewUrl] = useState<string | null>(null);

  const shareUrl = useMemo(() => {
    if (customUrl) return customUrl;
    return buildShareUrl(params.appUrl || BRAND.gameUrl, 'share');
  }, [customUrl, params.appUrl]);

  const shareText = useMemo(() => {
    if (customText) return customText;
    return buildSocialShareText('whatsapp', { ...params, appUrl: shareUrl, lang: params.lang ?? lang });
  }, [customText, params, shareUrl, lang]);

  useEffect(() => {
    setCopied(false);
    setCopyFailed(false);
    setStoryStatus('idle');
    if (storyPreviewUrl) {
      URL.revokeObjectURL(storyPreviewUrl);
      setStoryPreviewUrl(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shareText]);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  useEffect(() => {
    return () => {
      if (storyPreviewUrl) URL.revokeObjectURL(storyPreviewUrl);
    };
  }, [storyPreviewUrl]);

  if (!open) return null;

  const openExternal = androidView || isStandaloneWebApp();

  const copyTextSafe = async (text: string): Promise<boolean> => {
    if (window.MeahAndroid?.copyText) {
      try {
        window.MeahAndroid.copyText(text);
        return true;
      } catch { /* fall through */ }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fall through */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('aria-hidden', 'true');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch { /* fall through */ }
    const preview = document.querySelector<HTMLTextAreaElement>('#share-preview-text');
    preview?.focus();
    preview?.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  };

  const handleCopy = async () => {
    const ok = await copyTextSafe(shareText);
    if (!ok) {
      setCopied(false);
      setCopyFailed(true);
      return;
    }
    setCopyFailed(false);
    setCopied(true);
    trackEvent('share_copy', { mode });
  };

  const handleStoryShare = async () => {
    if (storyStatus === 'busy') return;
    setStoryStatus('busy');
    trackEvent('share_instagram', { mode: 'daily' });
    try {
      const blob = await generateStoryImageBlob({
        appName: isEn ? '100 a Day' : BRAND.name,
        gameDate: params.gameDate,
        score: params.score,
        correctCount: params.correctCount,
        results: params.results,
        lang: params.lang ?? lang,
      });
      if (storyPreviewUrl) URL.revokeObjectURL(storyPreviewUrl);
      setStoryPreviewUrl(URL.createObjectURL(blob));
      const outcome = await shareOrDownloadStoryImage(
        blob,
        `meah-bayom-${params.gameDate}.png`,
        isEn ? '100 a Day' : BRAND.name,
      );
      setStoryStatus(outcome);
      if (outcome === 'shared') trackEvent('share_completed', { mode: 'daily' });
    } catch {
      setStoryStatus('error');
    }
  };

  const handleNativeShare = async () => {
    if (window.MeahAndroid?.share) {
      window.MeahAndroid.share(params.appName, shareText, '');
      return;
    }
    if (!navigator.share) return;
    try {
      await navigator.share({ title: params.appName, text: shareText });
      trackEvent('share_completed', { mode });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <Modal aria-label={mode === 'challenge' ? (isEn ? 'Challenge a friend' : 'אתגר חבר לדו-קרב') : (isEn ? 'Share result' : 'שיתוף תוצאה')}>
      <div className="modal-sheet">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <h2 className="modal-title" style={{ margin: 0 }}>
            {mode === 'challenge'
              ? (isEn ? 'Invite a Friend to Duel' : 'הזמנת חבר לדו-קרב')
              : (isEn ? 'Share Your Result' : 'שיתוף התוצאה')}
          </h2>
          <button
            type="button"
            className="icon-btn"
            data-modal-close
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'סגירה'}
          >
            ✕
          </button>
        </div>

        <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem', marginTop: 0, marginBottom: 10 }}>
          {mode === 'challenge'
            ? (isEn
                ? 'Send the direct room link to your friend. Tapping opens the duel room immediately.'
                : 'בחרו ערוץ לשליחת קישור ישיר לחדר הפרטי. חבר שלוחץ נכנס מיד להזמנה.')
            : (isEn
                ? 'Share directly without revealing any questions or answers:'
                : 'שתפו בלחיצה אחת בלי לחשוף שאלות או תשובות:')}
        </p>

        {mode === 'daily' && params.results.length > 0 && (() => {
          const usedHints = params.results.filter((q) => Boolean(q.hint)).length;
          const rank = getDailyRank(params.score, usedHints, params.lang ?? lang);
          return (
            <div className="share-mini-preview">
              <div className="share-mini-info">
                <span className="share-mini-score tabular">{params.score}/100</span>
                <span className="share-mini-rank">{rank.title}</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                  {isEn ? `${params.correctCount}/20 correct · ${usedHints} hints` : `${params.correctCount}/20 נכונות · ${usedHints} רמזים`}
                </span>
              </div>
              <div className="daily-mini-grid" aria-hidden="true">
                {params.results.slice(0, 20).map((q, i) => (
                  <span
                    key={i}
                    className={`daily-mini-cell ${!q.isCorrect ? 'bad' : q.hint ? 'hint' : 'ok'}`}
                    style={{ width: 13, height: 13, borderRadius: 3 }}
                  />
                ))}
              </div>
            </div>
          );
        })()}

        <div className="share-channel-grid" role="group" aria-label={isEn ? 'Direct share channels' : 'ערוצי שיתוף ישירים'}>
          {CHANNELS.map((ch) => {
            const href = buildShareChannelUrl(ch.id, shareText, shareUrl);
            return (
              <a
                key={ch.id}
                href={href}
                target={openExternal ? '_self' : '_blank'}
                rel="noopener noreferrer"
                className="share-channel-btn"
                style={{ '--share-color': ch.color, textDecoration: 'none' } as React.CSSProperties}
                data-testid={`share-channel-${ch.id}`}
                onClick={() => trackEvent(`share_${ch.id}`, { mode })}
              >
                <span>{isEn ? ch.labelEn : ch.labelHe}</span>
              </a>
            );
          })}
        </div>

        <div className="field" style={{ marginTop: 12, marginBottom: 10 }}>
          <label htmlFor="share-preview-text">{isEn ? 'Share message' : 'נוסח השיתוף'}</label>
          <textarea
            id="share-preview-text"
            className="textarea"
            rows={mode === 'challenge' ? 4 : 9}
            readOnly
            dir={isEn ? 'ltr' : 'rtl'}
            style={{ fontSize: '0.78rem', lineHeight: 1.5, paddingBlock: 8, resize: 'none' }}
            value={shareText}
            data-testid="share-preview-text"
          />
        </div>

        {copyFailed && (
          <p className="alert-box error" role="alert">
            {isEn
              ? 'Automatic copy is unavailable. The text above is selected for manual copying.'
              : 'ההעתקה האוטומטית נחסמה. הטקסט למעלה מסומן להעתקה ידנית.'}
          </p>
        )}

        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className={`btn ${copied ? 'btn-warm' : 'btn-primary'} btn-block`}
            onClick={handleCopy}
            data-testid="copy-share-btn"
          >
            {copied ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
            <span>
              {copied
                ? (isEn ? 'Copied!' : 'הטקסט הועתק ללוח!')
                : (isEn ? 'Copy text' : 'העתקת טקסט')}
            </span>
          </button>

          {mode === 'daily' && (
            <button
              type="button"
              className="btn btn-secondary btn-block share-instagram-btn"
              onClick={handleStoryShare}
              disabled={storyStatus === 'busy'}
              data-testid="share-instagram-btn"
            >
              <span>
                {storyStatus === 'busy'
                  ? (isEn ? 'Creating Story image...' : 'יוצר תמונת סטורי...')
                  : storyStatus === 'shared'
                    ? (isEn ? 'Story image ready to share' : 'תמונת הסטורי נשלחה לשיתוף')
                    : storyStatus === 'downloaded'
                      ? (isEn ? 'Story image saved (ready for Instagram)' : 'התמונה נשמרה - מוכנה לסטורי באינסטגרם')
                      : storyStatus === 'error'
                        ? (isEn ? 'Could not create image. Try again.' : 'יצירת התמונה נכשלה. נסו שוב.')
                        : (isEn ? 'Instagram Story image (9:16)' : 'תמונת תוצאה לסטורי באינסטגרם')}
              </span>
            </button>
          )}

          {storyPreviewUrl && mode === 'daily' && (
            <div className="story-preview-wrap">
              <img
                src={storyPreviewUrl}
                alt={isEn ? 'Instagram Story result preview' : 'תצוגה מקדימה של תמונת התוצאה לסטורי'}
                className="story-preview-img"
              />
            </div>
          )}

          {(window.MeahAndroid?.share || (detectMobilePlatform() !== 'desktop' && typeof navigator !== 'undefined' && typeof navigator.share === 'function')) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-block"
              onClick={handleNativeShare}
            >
              <ShareIcon size={15} />
              <span>{isEn ? 'Open device share menu' : 'פתח תפריט שיתוף במכשיר'}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function GameShareButton({ menuItem = false, onAfterShare }: { menuItem?: boolean; onAfterShare?: () => void } = {}) {
  const { isEn } = useLanguage();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function shareGame() {
    const shareUrl = buildShareUrl(BRAND.gameUrl, 'share');
    const title = isEn ? '100 a Day' : BRAND.name;
    const shareBody = isEn
      ? 'Israeli trivia game | 100 a Day\n20 fresh daily questions, up to 100 points, 2 x 50:50 hints.\nPlay without sign-up:'
      : `משחק טריוויה ישראלי | ${BRAND.name}\n20 שאלות חדשות בכל יום, עד 100 נקודות, 2 רמזי 50:50.\nשחקו עכשיו בלי הרשמה:`;
    const text = `${shareBody} ${shareUrl}`;

    if (window.MeahAndroid?.share) {
      window.MeahAndroid.share(title, text, '');
      trackEvent('share_clicked', { mode: 'daily' });
      setStatus('copied');
      onAfterShare?.();
      window.setTimeout(() => setStatus('idle'), 2400);
      return;
    }

    if (detectMobilePlatform() !== 'desktop' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: shareBody, url: shareUrl });
        trackEvent('share_completed', { mode: 'daily' });
        onAfterShare?.();
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') {
          onAfterShare?.();
          return;
        }
      }
    }

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch { /* fall through */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, text.length);
        ok = document.execCommand('copy');
        ta.remove();
      } catch { /* fall through */ }
    }
    if (ok) {
      setStatus('copied');
      trackEvent('share_copy', { mode: 'daily' });
    } else {
      window.prompt(isEn ? 'Copy the link' : 'העתיקו את ההזמנה', text);
      setStatus('failed');
    }
    onAfterShare?.();
    window.setTimeout(() => setStatus('idle'), 2600);
  }

  const label = status === 'copied'
    ? isEn ? 'Link copied!' : 'הקישור הועתק!'
    : isEn ? 'Share the game' : 'שתפו את המשחק';

  return (
    <>
      <button
        type="button"
        role={menuItem ? 'menuitem' : undefined}
        className={menuItem ? 'daily-menu-share-btn' : 'icon-btn'}
        onClick={shareGame}
        data-testid="header-share-btn"
        aria-label={label}
        title={label}
      >
        {status === 'copied' ? <CheckIcon size={18} /> : <ShareIcon size={18} />}
        {menuItem && <span>{label}</span>}
      </button>
      {status === 'copied' && typeof document !== 'undefined' && createPortal(
        <div className="share-toast" role="status" aria-live="polite" data-testid="share-toast">
          {label}
        </div>,
        document.body,
      )}
    </>
  );
}
