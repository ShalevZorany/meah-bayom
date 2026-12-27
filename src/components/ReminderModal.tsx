import { Modal } from './Modal';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useLanguage } from '../lib/i18n';
import {
  detectMobilePlatform,
  isStandaloneWebApp,
  supportsWebPush,
  urlBase64ToUint8Array,
} from '../lib/pwa';
import { BellIcon, CheckIcon, SmartphoneIcon } from './UiIcons';
import { trackEvent } from '../lib/analytics';

const QUICK_HOURS = [9, 12, 18, 21] as const;

function formatHour(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

export function ReminderModal({
  open,
  onClose,
  onOpenInstallGuide,
  onStatusChanged,
}: {
  open: boolean;
  onClose: () => void;
  onOpenInstallGuide: () => void;
  onStatusChanged: (enabled: boolean) => void;
}) {
  const { isEn } = useLanguage();
  const [hour, setHour] = useState<number>(12);
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const platform = detectMobilePlatform();
  const standalone = isStandaloneWebApp();
  const pushSupported = supportsWebPush();
  const needsIosInstall = platform === 'ios' && !standalone && !pushSupported;
  const permissionDenied =
    typeof Notification !== 'undefined' && Notification.permission === 'denied';

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    setMsg('');
    setLoading(true);
    setConfigured(null);
    setEnabled(false);

    (async () => {
      try {
        const cfg = await api.getNotificationConfig();
        if (!active) return;
        setConfigured(cfg.configured);
        setVapidPublicKey(cfg.vapidPublicKey);
        setHour(cfg.defaultHour ?? 12);

        if ('serviceWorker' in navigator && pushSupported) {
          const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
          const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
          if (sub && active) {
            const st = await api.getNotificationStatus(sub.endpoint).catch(() => null);
            if (st && active) {
              setEnabled(st.enabled);
              if (Number.isInteger(st.reminderHour)) setHour(st.reminderHour);
              onStatusChanged(st.enabled);
            }
          } else if (active) {
            setEnabled(false);
            onStatusChanged(false);
          }
        }
      } catch {
        if (active) setError('לא ניתן לטעון את הגדרות התזכורת. נסו לפתוח את החלון שוב.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [open, pushSupported, onStatusChanged]);

  if (!open) return null;

  const ensureSubscription = async (): Promise<PushSubscription> => {
    if (!('serviceWorker' in navigator)) {
      throw new Error(isEn ? 'Service Worker not supported' : 'הדפדפן אינו תומך בהתראות');
    }
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js');
    }
    await navigator.serviceWorker.ready;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      if (!vapidPublicKey) {
        throw new Error(isEn ? 'Push notifications not configured on server' : 'מערכת ההתראות טרם הוגדרה בשרת');
      }
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    return sub;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!pushSupported) {
      setError(
        needsIosInstall
          ? isEn
            ? 'On iPhone, add the site to your Home Screen first to enable notifications.'
            : 'באייפון יש להוסיף קודם את האתר למסך הבית כדי להפעיל התראות.'
          : isEn
            ? 'Push notifications are not supported in this browser.'
            : 'הדפדפן הנוכחי אינו תומך בהתראות.'
      );
      return;
    }

    setSaving(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setError(
          isEn
            ? 'Notification permission was denied. Enable notifications in your browser settings.'
            : 'הרשאת ההתראות נדחתה. יש לאפשר התראות בהגדרות הדפדפן או המכשיר.'
        );
        return;
      }
      const sub = await ensureSubscription();
      const json = sub.toJSON();
      await api.subscribeNotifications({
        endpoint: sub.endpoint,
        keys: {
          p256dh: json.keys?.p256dh || '',
          auth: json.keys?.auth || '',
        },
        reminderHour: hour,
      });
      setEnabled(true);
      onStatusChanged(true);
      trackEvent('reminder_enabled', { mode: 'daily', hour });
      setMsg(
        isEn
          ? `Daily reminder scheduled for ${formatHour(hour)} Israel time.`
          : `התזכורת היומית הוגדרה לשעה ${formatHour(hour)} לפי שעון ישראל.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : isEn ? 'Failed to enable reminder' : 'לא ניתן היה להפעיל את ההתראה');
    } finally {
      setSaving(false);
    }
  };

  const handleDisable = async () => {
    setError('');
    setMsg('');
    setSaving(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await api.unsubscribeNotifications(sub.endpoint);
      }
      setEnabled(false);
      onStatusChanged(false);
      trackEvent('reminder_disabled', { mode: 'daily' });
      setMsg(isEn ? 'Daily reminder turned off.' : 'התזכורת היומית כובתה.');
    } catch (err) {
      setError(err instanceof Error ? err.message : isEn ? 'Failed to turn off reminder' : 'שגיאה בכיבוי ההתראה');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setError('');
    setMsg('');
    setTesting(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) {
        setError(isEn ? 'Enable the reminder first.' : 'הפעל קודם את התזכורת.');
        return;
      }
      await api.sendTestNotification(sub.endpoint);
      setMsg(isEn ? 'Test notification sent!' : 'התראת ניסיון נשלחה למכשיר.');
    } catch (err) {
      setError(err instanceof Error ? err.message : isEn ? 'Test notification failed' : 'שליחת התראת הניסיון נכשלה');
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal aria-label={isEn ? 'Daily Reminder Notification' : 'התראת תזכורת יומית'}
    >
      <div className="modal-sheet" style={{ maxWidth: 440 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <h2 className="modal-title" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <BellIcon size={20} />
            <span>{isEn ? 'Daily Reminder' : 'התראת תזכורת יומית'}</span>
          </h2>
          <button type="button" className="icon-btn" data-modal-close onClick={onClose} aria-label={isEn ? 'Close' : 'סגירה'}>
            ✕
          </button>
        </div>

        <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem', marginTop: 0, marginBottom: 12 }}>
          {isEn
            ? 'Choose what time you want a daily reminder to play (Israel time). If you already finished today, no reminder is sent.'
            : 'בחרו שעה לקבלת תזכורת יומית למשחק (שעון ישראל). אם כבר השלמתם את המשחק של היום, לא תישלח תזכורת.'}
        </p>

        {needsIosInstall && (
          <div className="alert-box info" style={{ display: 'grid', gap: 8 }}>
            <span>
              {isEn
                ? 'On iPhone, push notifications work after adding the site to your Home Screen (WebApp).'
                : 'באייפון התראות פועלות רק מתוך האפליקציה שהותקנה במסך הבית (WebApp).'}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                onClose();
                onOpenInstallGuide();
              }}
            >
              <SmartphoneIcon size={15} />
              <span>{isEn ? 'How to add to Home Screen' : 'הוראות הוספה למסך הבית'}</span>
            </button>
          </div>
        )}

        {!needsIosInstall && !pushSupported && (
          <div className="alert-box info">הדפדפן הנוכחי אינו תומך בהתראות.</div>
        )}

        {permissionDenied && (
          <div className="alert-box error">
            {isEn
              ? 'Notifications are blocked for this site. Please allow notifications in your browser or phone settings.'
              : 'ההתראות חסומות בדפדפן עבור אתר זה. אפשרו התראות בהגדרות הדפדפן או המכשיר.'}
          </div>
        )}

        {configured === false && (
          <div className="alert-box error">
            {isEn ? 'Push notifications are not configured yet on the server.' : 'שליחת ההתראות טרם הוגדרה בשרת.'}
          </div>
        )}

        {msg && (
          <div className="alert-box info" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckIcon size={16} />
            <span>{msg}</span>
          </div>
        )}
        {error && <div className="alert-box error">{error}</div>}

        <form onSubmit={handleSave} style={{ display: 'grid', gap: 12 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="reminder-hour-select">
              {isEn ? 'Reminder hour (Israel time)' : 'שעת תזכורת (שעון ישראל)'}
            </label>
            <select
              id="reminder-hour-select"
              className="select"
              dir="ltr"
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
              disabled={loading || saving}
              data-testid="reminder-hour-select"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {formatHour(h)}
                </option>
              ))}
            </select>
          </div>

          <div className="quick-hours-row">
            {QUICK_HOURS.map((qh) => (
              <button
                key={qh}
                type="button"
                className={`tab-btn ${hour === qh ? 'active' : ''}`}
                dir="ltr"
                onClick={() => setHour(qh)}
              >
                {formatHour(qh)}
              </button>
            ))}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={loading || saving || !configured || !pushSupported || permissionDenied}
            data-testid="reminder-save-btn"
          >
            <BellIcon size={17} />
            <span>
              {saving
                ? isEn ? 'Saving...' : 'שומר...'
                : enabled
                  ? isEn ? `Update Reminder (${formatHour(hour)})` : `עדכן שעת תזכורת (${formatHour(hour)})`
                  : isEn ? `Enable Daily Reminder (${formatHour(hour)})` : `הפעל תזכורת יומית (${formatHour(hour)})`}
            </span>
          </button>

          {enabled && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleTest}
                disabled={testing || saving}
                data-testid="reminder-test-btn"
              >
                <span>{testing ? (isEn ? 'Sending...' : 'שולח...') : isEn ? 'Send Test' : 'שלח התראת ניסיון'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDisable}
                disabled={saving}
                data-testid="reminder-disable-btn"
              >
                <span>{isEn ? 'Turn Off' : 'כבה תזכורת'}</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </Modal>
  );
}
