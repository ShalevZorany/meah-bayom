import { Modal } from './Modal';
import { useState } from 'react';
import { BRAND } from '../config/brand';
import { useLanguage } from '../lib/i18n';
import {
  detectMobilePlatform,
  isInAppBrowser,
  type BeforeInstallPromptEvent,
} from '../lib/pwa';
import { ShareIosIcon, SmartphoneIcon } from './UiIcons';

export function InstallGuideModal({
  open,
  initialTab,
  deferredPrompt,
  onClearDeferredPrompt,
  onClose,
}: {
  open: boolean;
  initialTab?: 'ios' | 'android';
  deferredPrompt: BeforeInstallPromptEvent | null;
  onClearDeferredPrompt: () => void;
  onClose: () => void;
}) {
  const { isEn } = useLanguage();
  const [selected, setTab] = useState<'ios' | 'android'>(() =>
    initialTab ?? (detectMobilePlatform() === 'android' ? 'android' : 'ios')
  );
  const [installing, setInstalling] = useState(false);

  if (!open) return null;

  const platform = detectMobilePlatform();
  const tab = platform === 'desktop' ? selected : platform;
  const inApp = isInAppBrowser();

  const handleAndroidInstall = async () => {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      onClearDeferredPrompt();
      onClose();
    } catch {
      // User dismissed or browser blocked prompt
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Modal aria-label={isEn ? 'Add to Home Screen' : 'הוספה למסך הבית'}
    >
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
            <SmartphoneIcon size={20} />
            <span>{isEn ? 'Add to Home Screen' : 'הוספה למסך הבית'}</span>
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

        <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem', marginTop: 0, marginBottom: 12 }}>
          {isEn
            ? `Open the game like an app, directly from your home screen.`
            : `כך תוכלו לפתוח את ${BRAND.name} ישירות ממסך הבית כאפליקציית אינטרנט.`}
        </p>

        {platform === 'desktop' && <div className="tabs-row"  style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 14 }} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ios'}
            className={`tab-btn ${tab === 'ios' ? 'active' : ''}`}
            onClick={() => setTab('ios')}
            data-testid="install-tab-ios"
          >
            {isEn ? 'iPhone (Safari)' : 'אייפון (Safari)'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'android'}
            className={`tab-btn ${tab === 'android' ? 'active' : ''}`}
            onClick={() => setTab('android')}
            data-testid="install-tab-android"
          >
            {isEn ? 'Android (Chrome)' : 'אנדרואיד (Chrome)'}
          </button>
        </div>}

        {tab === 'ios' ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {inApp && (
              <div className="alert-box info" style={{ marginBottom: 0 }}>
                {isEn
                  ? 'You are inside an in-app browser (e.g. WhatsApp). Tap the Safari icon first to open in Safari.'
                  : 'פתחת את הקישור מתוך דפדפן פנימי (כמו וואטסאפ). לחץ תחילה על פתיחה בדפדפן Safari.'}
              </div>
            )}
            <ol className="install-steps">
              <li>
                <span className="install-step-num">1</span>
                <div>
                  <strong>{isEn ? 'Open in Safari' : 'פתחו את האתר בדפדפן Safari'}</strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'Make sure you are viewing the site in Apple Safari.'
                      : 'ודאו שהעמוד פתוח בדפדפן Safari של האייפון.'}
                  </div>
                </div>
              </li>
              <li>
                <span className="install-step-num">2</span>
                <div>
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span>{isEn ? 'Tap the Share button' : 'לחצו על כפתור השיתוף'}</span>
                    <ShareIosIcon size={16} />
                  </strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'If Share is hidden, open the More (…) menu and tap Share.'
                      : 'אם הכפתור לא מופיע, פתחו את תפריט האפשרויות (…) ובחרו ״שיתוף״.'}
                  </div>
                </div>
              </li>
              <li>
                <span className="install-step-num">3</span>
                <div>
                  <strong>{isEn ? 'Tap "Add to Home Screen"' : 'בחרו "הוסף למסך הבית" (+)'}</strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'If available, turn on “Open as Web App”, then tap “Add”.'
                      : 'אם מופיעה האפשרות ״פתיחה כאפליקציית אינטרנט״ (Open as Web App), הפעילו אותה ולחצו על ״הוסף״.'}
                  </div>
                </div>
              </li>
            </ol>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {deferredPrompt && (
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handleAndroidInstall}
                disabled={installing}
                data-testid="android-native-install-btn"
              >
                <SmartphoneIcon size={17} />
                <span>
                  {installing
                    ? isEn ? 'Installing...' : 'מתקין...'
                    : isEn ? 'Install to Home Screen Now' : 'התקן למסך הבית עכשיו'}
                </span>
              </button>
            )}
            <ol className="install-steps">
              <li>
                <span className="install-step-num">1</span>
                <div>
                  <strong>{isEn ? 'Open in Chrome' : 'פתחו את האתר בדפדפן Chrome'}</strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'Make sure the site is open in Google Chrome.'
                      : 'ודאו שהאתר פתוח בדפדפן Chrome.'}
                  </div>
                </div>
              </li>
              <li>
                <span className="install-step-num">2</span>
                <div>
                  <strong>{isEn ? 'Tap the menu (⋮)' : 'לחצו על תפריט שלוש הנקודות (⋮)'}</strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'At the top corner of Chrome, tap the three-dot menu icon.'
                      : 'בפינה העליונה של הדפדפן לחצו על אייקון שלוש הנקודות.'}
                  </div>
                </div>
              </li>
              <li>
                <span className="install-step-num">3</span>
                <div>
                  <strong>{isEn ? 'Choose “Install and create shortcut”' : 'בחרו ״התקנה ויצירת קיצור דרך״'}</strong>
                  <div className="install-step-sub">
                    {isEn
                      ? 'Tap “Install”. Some Chrome versions show “Add to Home screen” or “Install app” directly in the menu.'
                      : 'לחצו על ״התקנה״. בחלק מגרסאות הדפדפן אפשר לבחור ישירות בתפריט ״הוספה למסך הבית״ או ״התקנת אפליקציה״.'}
                  </div>
                </div>
              </li>
            </ol>
          </div>
        )}
      </div>
    </Modal>
  );
}
