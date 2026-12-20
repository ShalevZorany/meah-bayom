import { Modal } from './Modal';
import { useEffect, useMemo, useState } from 'react';
import {
  buildSocialShareText,
  type ShareParams,
  type SocialNetwork,
} from '../../shared/gameLogic';
import { CheckIcon, CopyIcon, ShareIcon } from './UiIcons';
import { trackEvent } from '../lib/analytics';

const NETWORKS: Array<{ id: SocialNetwork; label: string }> = [
  { id: 'whatsapp', label: 'וואטסאפ' },
  { id: 'telegram', label: 'טלגרם' },
  { id: 'x', label: 'X / טוויטר' },
  { id: 'instagram', label: 'אינסטגרם' },
  { id: 'facebook', label: 'פייסבוק' },
  { id: 'threads', label: 'ת׳רדס' },
];

export function ShareModal({
  open,
  params,
  onClose,
}: {
  open: boolean;
  params: ShareParams;
  onClose: () => void;
}) {
  const [network, setNetwork] = useState<SocialNetwork>('whatsapp');
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const generatedText = useMemo(
    () => buildSocialShareText(network, params),
    [network, params]
  );

  const [draftText, setDraftText] = useState(generatedText);

  useEffect(() => {
    setDraftText(generatedText);
    setCopied(false);
    setCopyFailed(false);
  }, [generatedText, open]);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  if (!open) return null;

  const activeLabel = NETWORKS.find((n) => n.id === network)?.label ?? '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
    } catch {
      // Keep the visible text selected if the browser requires manual copying.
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
    trackEvent('share_copied', {
      social_network: network,
      score: params.score,
      answered_count: params.answeredCount,
    });
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: params.appName,
        text: draftText,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <Modal aria-label="שיתוף ופרסום תוצאה">
      <div className="modal-sheet" style={{ maxWidth: 460 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <h2 className="modal-title" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <ShareIcon size={20} />
            <span>שיתוף ופרסום תוצאה</span>
          </h2>
          <button type="button" className="icon-btn" data-modal-close onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </div>

        <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
          בחר רשת חברתית, העתק את הנוסח המותאם והדבק בקלות (ללא חשיפת תשובות):
        </p>

        <div className="network-grid" role="tablist" aria-label="בחירת רשת חברתית">
          {NETWORKS.map((n) => (
            <button
              key={n.id}
              type="button"
              role="tab"
              aria-selected={network === n.id}
              className={`network-pill ${network === n.id ? 'active' : ''}`}
              onClick={() => setNetwork(n.id)}
              data-testid={`share-net-${n.id}`}
            >
              {n.label}
            </button>
          ))}
        </div>

        <div className="field" style={{ marginTop: 10, marginBottom: 12 }}>
          <label htmlFor="share-preview-text">נוסח מותאם ל-{activeLabel}</label>
          <textarea
            id="share-preview-text"
            className="textarea"
            rows={6}
            style={{ fontSize: '0.9rem', lineHeight: 1.45, resize: 'none' }}
            value={draftText}
            onChange={(e) => {
              setDraftText(e.target.value);
              setCopied(false);
              setCopyFailed(false);
            }}
            data-testid="share-preview-textarea"
          />
        </div>

        {copyFailed && <p role="alert">ההעתקה נכשלה. אפשר להעתיק את הטקסט המסומן ידנית.</p>}
        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className={`btn ${copied ? 'btn-warm' : 'btn-primary'} btn-block`}
            onClick={handleCopy}
            disabled={!draftText.trim()}
            data-testid="share-copy-btn"
          >
            {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
            <span>{copied ? `הועתק ללוח! מוכן להדבקה ב-${activeLabel}` : `העתק נוסח ל-${activeLabel}`}</span>
          </button>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-block"
              onClick={handleNativeShare}
            >
              <ShareIcon size={16} />
              <span>פתח תפריט שיתוף במכשיר</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
