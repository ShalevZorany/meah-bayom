import { BRAND } from '../config/brand';
import { useLanguage } from '../lib/i18n';
import { Modal } from './Modal';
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

  const openChannel = (channel: DirectChannel) => {
    trackEvent(`share_${channel}`, { mode });
    const targetUrl = buildShareChannelUrl(channel, shareText, shareUrl);
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      const preview = document.querySelector<HTMLTextAreaElement>('#share-preview-text');
      preview?.focus();
      preview?.select();
      try {
        if (!document.execCommand('copy')) throw new Error();
      } catch {
        setCopied(false);
        setCopyFailed(true);
        return;
      }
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
          {CHANNELS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className="share-channel-btn"
              data-testid={`share-channel-${ch.id}`}
              style={{ '--share-color': ch.color } as React.CSSProperties}
              onClick={() => openChannel(ch.id)}
            >
              <span>{isEn ? ch.labelEn : ch.labelHe}</span>
            </button>
          ))}
        </div>

        <div className="field" style={{ marginTop: 12, marginBottom: 10 }}>
          <label htmlFor="share-preview-text">{isEn ? 'Share message' : 'נוסח השיתוף'}</label>
          <textarea
            id="share-preview-text"
            className="textarea"
            rows={mode === 'challenge' ? 4 : 8}
            readOnly
            dir={isEn ? 'ltr' : 'rtl'}
            style={{ fontSize: '0.8rem', lineHeight: 1.4, paddingBlock: 8, resize: 'none' }}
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

          {(window.MeahAndroid?.share || typeof navigator !== 'undefined' && typeof navigator.share === 'function') && (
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

export function GameShareButton() {
  const { isEn } = useLanguage();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copyGame() {
    const shareUrl = buildShareUrl(BRAND.gameUrl, 'share');
    const text = isEn
      ? `Israeli trivia game | 100 a Day\n20 fresh daily questions, up to 100 points, 4 hints.\nPlay without sign-up: ${shareUrl}`
      : `משחק טריוויה ישראלי | ${BRAND.name}\n20 שאלות חדשות בכל יום, עד 100 נקודות, 4 רמזים.\nשחקו עכשיו בלי הרשמה: ${shareUrl}`;
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
      trackEvent('share_copy', { mode: 'daily' });
    } catch {
      window.prompt(isEn ? 'Copy the link' : 'העתיקו את ההזמנה', text);
      setStatus('failed');
    }
    window.setTimeout(() => setStatus('idle'), 2400);
  }

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={copyGame}
      data-testid="header-share-btn"
      aria-label={
        status === 'copied'
          ? isEn ? 'Link copied' : 'הקישור הועתק'
          : isEn ? 'Share the game' : 'שתפו את המשחק'
      }
      title={isEn ? 'Share the game' : 'שתפו את המשחק'}
    >
      {status === 'copied' ? <CheckIcon /> : <ShareIcon />}
    </button>
  );
}
