import { useEffect, useState } from 'react';

export function ConfettiCelebration({
  open,
  title,
  subtitle,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle: string;
  onClose: () => void;
}) {
  const [pieces] = useState(() =>
    Array.from({ length: 36 }, (_, i) => ({
      id: i,
      left: `${(i * 29) % 100}%`,
      delay: `${(i % 9) * 0.12}s`,
      color: ['#0E6BA8', '#E08E1B', '#157A56', '#B84A39', '#5B5F97'][i % 5],
      size: 8 + (i % 4) * 3,
    }))
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
        }}
        aria-hidden="true"
      >
        {pieces.map((p) => (
          <span
            key={p.id}
            style={{
              position: 'absolute',
              top: '-14px',
              left: p.left,
              width: p.size,
              height: p.size * 1.4,
              background: p.color,
              borderRadius: 3,
              animation: `confetti-fall 2.6s ease-in ${p.delay} infinite`,
            }}
          />
        ))}
        <style>{`
          @keyframes confetti-fall {
            0% { transform: translateY(0) rotate(0deg); opacity: 1; }
            100% { transform: translateY(105vh) rotate(540deg); opacity: 0.2; }
          }
        `}</style>
      </div>

      <div className="modal-sheet" style={{ textAlign: 'center', position: 'relative', zIndex: 2 }}>
        <svg width="78" height="78" viewBox="0 0 80 80" style={{ margin: '0 auto 10px' }} aria-hidden="true">
          <circle cx="40" cy="40" r="36" fill="var(--accent-warm-soft)" stroke="var(--accent-warm)" strokeWidth="4" />
          <text
            x="40"
            y="48"
            textAnchor="middle"
            fontFamily="Rubik, sans-serif"
            fontWeight="900"
            fontSize="24"
            fill="var(--accent-warm-dark)"
          >
            1000
          </text>
        </svg>
        <h2 className="modal-title">{title}</h2>
        <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>{subtitle}</p>
        <button type="button" className="btn btn-warm btn-block" onClick={onClose}>
          מעולה, המשך
        </button>
      </div>
    </div>
  );
}
