export interface AvatarOption {
  id: string;
  label: string;
  bg: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'owl', label: 'ינשוף חכם', bg: '#E3EEF7' },
  { id: 'fox', label: 'שועל מדבר', bg: '#FCEAD9' },
  { id: 'turtle', label: 'צב ים', bg: '#E1F3EB' },
  { id: 'cat', label: 'חתול רחוב', bg: '#EFEAF8' },
  { id: 'hoopoe', label: 'דוכיפת', bg: '#FBF0D9' },
  { id: 'flamingo', label: 'פלמינגו', bg: '#FCE5EB' },
  { id: 'hedgehog', label: 'קיפוד', bg: '#EFEBE2' },
  { id: 'dolphin', label: 'דולפין', bg: '#DFF1F7' },
];

export function AvatarIcon({ avatarId, size = 36 }: { avatarId: string; size?: number }) {
  const opt = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={opt.label}
      style={{ flexShrink: 0, borderRadius: '50%', display: 'block' }}
    >
      <circle cx="32" cy="32" r="32" fill={opt.bg} />
      {opt.id === 'owl' && (
        <g>
          <path d="M16 44 C16 24 22 15 32 15 C42 15 48 24 48 44 Z" fill="#3B5B82" />
          <path d="M18 16 L24 22 L17 24 Z M46 16 L40 22 L47 24 Z" fill="#2A4362" />
          <circle cx="25" cy="30" r="7" fill="#FFFFFF" />
          <circle cx="39" cy="30" r="7" fill="#FFFFFF" />
          <circle cx="25" cy="30" r="3.2" fill="#162133" />
          <circle cx="39" cy="30" r="3.2" fill="#162133" />
          <polygon points="32,33 28.5,39 35.5,39" fill="#E08E1B" />
        </g>
      )}
      {opt.id === 'fox' && (
        <g>
          <polygon points="15,16 26,24 16,32" fill="#D46A28" />
          <polygon points="49,16 38,24 48,32" fill="#D46A28" />
          <circle cx="32" cy="34" r="16" fill="#E07A35" />
          <path d="M18 37 Q32 52 46 37 Q32 42 18 37 Z" fill="#FFF8EE" />
          <circle cx="26" cy="32" r="2.6" fill="#162133" />
          <circle cx="38" cy="32" r="2.6" fill="#162133" />
          <circle cx="32" cy="38" r="3" fill="#162133" />
        </g>
      )}
      {opt.id === 'turtle' && (
        <g>
          <ellipse cx="32" cy="38" rx="18" ry="13" fill="#2A7F62" />
          <path d="M22 36 L32 30 L42 36 L38 45 L26 45 Z" fill="#1B5E48" />
          <circle cx="32" cy="21" r="8" fill="#52A382" />
          <circle cx="29" cy="20" r="1.9" fill="#162133" />
          <circle cx="35" cy="20" r="1.9" fill="#162133" />
        </g>
      )}
      {opt.id === 'cat' && (
        <g>
          <polygon points="17,15 27,24 17,31" fill="#5B5F97" />
          <polygon points="47,15 37,24 47,31" fill="#5B5F97" />
          <circle cx="32" cy="35" r="16" fill="#6D72AD" />
          <circle cx="26" cy="33" r="2.6" fill="#FFFDF8" />
          <circle cx="38" cy="33" r="2.6" fill="#FFFDF8" />
          <circle cx="26" cy="33" r="1.3" fill="#162133" />
          <circle cx="38" cy="33" r="1.3" fill="#162133" />
          <polygon points="32,37 29.5,40 34.5,40" fill="#F29CB0" />
          <path d="M15 38 L24 39 M15 42 L24 41 M49 38 L40 39 M49 42 L40 41" stroke="#FFFDF8" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )}
      {opt.id === 'hoopoe' && (
        <g>
          <path d="M24 22 L19 11 L28 18 L31 9 L35 18 L43 12 L39 22 Z" fill="#D98212" />
          <circle cx="32" cy="34" r="14" fill="#E8A44C" />
          <path d="M44 33 L56 36 L44 39 Z" fill="#2A3342" />
          <circle cx="36" cy="32" r="2.5" fill="#162133" />
          <path d="M20 40 L34 40 M22 44 L34 44" stroke="#162133" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {opt.id === 'flamingo' && (
        <g>
          <path d="M36 48 C36 32 34 22 28 22 C23 22 22 27 25 30" fill="none" stroke="#D95D7A" strokeWidth="7" strokeLinecap="round" />
          <circle cx="27" cy="22" r="7.5" fill="#E36F8A" />
          <path d="M21 22 L13 27 L20 28 Z" fill="#162133" />
          <circle cx="26" cy="21" r="1.8" fill="#162133" />
        </g>
      )}
      {opt.id === 'hedgehog' && (
        <g>
          <circle cx="32" cy="35" r="18" fill="#6F5643" />
          <circle cx="32" cy="38" r="12.5" fill="#DFC7AE" />
          <circle cx="27" cy="35" r="2.3" fill="#162133" />
          <circle cx="37" cy="35" r="2.3" fill="#162133" />
          <circle cx="32" cy="40" r="2.8" fill="#162133" />
        </g>
      )}
      {opt.id === 'dolphin' && (
        <g>
          <path d="M16 42 C18 23 32 16 44 24 C49 27 51 32 52 36 C45 36 41 42 35 46 C28 49 18 48 16 42 Z" fill="#0E6BA8" />
          <path d="M22 43 C27 36 36 34 45 36 C40 43 30 47 22 43 Z" fill="#B8DFF5" />
          <circle cx="40" cy="28" r="2.2" fill="#FFFFFF" />
          <circle cx="40.5" cy="28" r="1.1" fill="#162133" />
        </g>
      )}
    </svg>
  );
}
