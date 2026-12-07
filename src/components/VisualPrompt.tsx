import type { VisualType } from '../../shared/types';

interface FlagPayload {
  kind: 'hstripes' | 'vstripes' | 'nordic' | 'circle' | 'cross' | 'canton';
  colors: string[];
  label?: string;
}

interface ShapePayload {
  kind: 'polygon' | 'angle' | 'fraction' | 'orbit' | 'music_note';
  sides?: number;
  value?: number;
  total?: number;
  label?: string;
}

export function VisualPrompt({
  visualType,
  visualPayload,
}: {
  visualType: VisualType;
  visualPayload: string | null;
}) {
  if (!visualType || !visualPayload) return null;

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(visualPayload) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (visualType === 'flag') {
    const f = parsed as unknown as FlagPayload;
    return (
      <div className="visual-prompt-box" aria-label="איור דגל לזיהוי">
        <svg width="210" height="132" viewBox="0 0 210 132" style={{ border: '1.5px solid var(--border-soft)' }}>
          {f.kind === 'hstripes' &&
            f.colors.map((c, idx) => {
              const h = 132 / f.colors.length;
              return <rect key={idx} x="0" y={idx * h} width="210" height={h + 0.5} fill={c} />;
            })}
          {f.kind === 'vstripes' &&
            f.colors.map((c, idx) => {
              const w = 210 / f.colors.length;
              return <rect key={idx} x={idx * w} y="0" width={w + 0.5} height="132" fill={c} />;
            })}
          {f.kind === 'circle' && (
            <>
              <rect x="0" y="0" width="210" height="132" fill={f.colors[0] || '#FFFFFF'} />
              <circle cx="105" cy="66" r="36" fill={f.colors[1] || '#BC002D'} />
            </>
          )}
          {f.kind === 'nordic' && (
            <>
              <rect x="0" y="0" width="210" height="132" fill={f.colors[0]} />
              <rect x="64" y="0" width="24" height="132" fill={f.colors[1]} />
              <rect x="0" y="54" width="210" height="24" fill={f.colors[1]} />
              {f.colors[2] && (
                <>
                  <rect x="70" y="0" width="12" height="132" fill={f.colors[2]} />
                  <rect x="0" y="60" width="210" height="12" fill={f.colors[2]} />
                </>
              )}
            </>
          )}
          {f.kind === 'cross' && (
            <>
              <rect x="0" y="0" width="210" height="132" fill={f.colors[0]} />
              <rect x="88" y="24" width="34" height="84" fill={f.colors[1]} />
              <rect x="63" y="49" width="84" height="34" fill={f.colors[1]} />
            </>
          )}
        </svg>
      </div>
    );
  }

  if (visualType === 'shape' || visualType === 'diagram' || visualType === 'music') {
    const s = parsed as unknown as ShapePayload;
    if (s.kind === 'polygon' && s.sides) {
      const pts: string[] = [];
      for (let i = 0; i < s.sides; i++) {
        const angle = (Math.PI * 2 * i) / s.sides - Math.PI / 2;
        const x = 90 + Math.cos(angle) * 52;
        const y = 66 + Math.sin(angle) * 52;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return (
        <div className="visual-prompt-box" aria-label="צורה גאומטרית לזיהוי">
          <svg width="180" height="132" viewBox="0 0 180 132">
            <polygon
              points={pts.join(' ')}
              fill="var(--accent-primary-soft)"
              stroke="var(--accent-primary)"
              strokeWidth="4"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      );
    }

    if (s.kind === 'orbit' && s.value) {
      const count = Math.min(8, Math.max(1, s.value));
      return (
        <div className="visual-prompt-box" aria-label="תרשים מסלול כוכב לכת">
          <svg width="240" height="110" viewBox="0 0 240 110">
            <circle cx="24" cy="55" r="16" fill="#E08E1B" />
            {Array.from({ length: 8 }, (_, idx) => {
              const cx = 56 + idx * 23;
              const isTarget = idx + 1 === count;
              return (
                <g key={idx}>
                  <circle
                    cx={cx}
                    cy={55}
                    r={isTarget ? 9 : 5}
                    fill={isTarget ? 'var(--accent-primary)' : 'var(--border-soft)'}
                    stroke={isTarget ? 'var(--ink-primary)' : 'none'}
                    strokeWidth="2"
                  />
                  {isTarget && (
                    <text
                      x={cx}
                      y={90}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="800"
                      fill="var(--accent-primary)"
                    >
                      ?
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      );
    }
  }

  return null;
}
