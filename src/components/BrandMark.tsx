import { BRAND } from '../config/brand';
import { useLanguage } from '../lib/i18n';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  const { isEn } = useLanguage();
  const title = isEn ? '100 a Day' : BRAND.name;
  const tagline = isEn ? '100 fresh questions every midnight' : BRAND.tagline;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <svg
        width={compact ? 34 : 40}
        height={compact ? 34 : 40}
        viewBox="0 0 64 64"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <rect width="64" height="64" rx="15" fill="var(--accent-primary)" />
        <circle cx="32" cy="32" r="21" fill="#FAF8F3" />
        <path
          d="M32 6 L34.5 11.5 L29.5 11.5 Z M32 58 L34.5 52.5 L29.5 52.5 Z M6 32 L11.5 29.5 L11.5 34.5 Z M58 32 L52.5 29.5 L52.5 34.5 Z"
          fill="var(--accent-warm)"
        />
        <text
          x="32"
          y="37.5"
          textAnchor="middle"
          fontFamily="Rubik, sans-serif"
          fontWeight="900"
          fontSize="18"
          fill="#162133"
          letterSpacing="-1"
        >
          100
        </text>
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 900,
            fontSize: compact ? '1.08rem' : '1.22rem',
            letterSpacing: '-0.02em',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </span>
        {!compact && (
          <span className="brand-tagline" style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {tagline}
          </span>
        )}
      </div>
    </div>
  );
}
