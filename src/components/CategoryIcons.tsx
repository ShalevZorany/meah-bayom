export function CategoryIcon({ iconKey, size = 16 }: { iconKey: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  switch (iconKey) {
    case 'compass':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'atom':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-35 12 12)" />
        </svg>
      );
    case 'globe':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.5 12h17M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
        </svg>
      );
    case 'chip':
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" />
        </svg>
      );
    case 'film':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M7 5v14M17 5v14M3 12h18" />
        </svg>
      );
    case 'music':
      return (
        <svg {...common}>
          <path d="M9 18V6l11-2v12" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="17.5" cy="16" r="2.5" />
        </svg>
      );
    case 'trophy':
      return (
        <svg {...common}>
          <path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4Z" />
          <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
        </svg>
      );
    case 'leaf':
      return (
        <svg {...common}>
          <path d="M5 20C5 10 11 4 20 4c0 9-6 15-15 16Z" />
          <path d="M5 20l8-8" />
        </svg>
      );
    case 'bowl':
      return (
        <svg {...common}>
          <path d="M4 11h16a8 8 0 0 1-16 0Z" />
          <path d="M9 7V5M12 7V4M15 7V5M8 20h8" />
        </svg>
      );
    case 'book':
      return (
        <svg {...common}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21V5.5Z" />
          <path d="M8 7h8M8 11h6" />
        </svg>
      );
    case 'star':
      return (
        <svg {...common}>
          <polygon points="12,3 14.8,9 21,9.6 16.3,13.9 17.7,20 12,16.8 6.3,20 7.7,13.9 3,9.6 9.2,9" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path d="M12 20.5s-7.5-4.7-9.2-9.2C1.7 8.4 3.5 5 6.8 5c2 0 3.5 1.1 5.2 2.9C13.7 6.1 15.2 5 17.2 5c3.3 0 5.1 3.4 4 6.3-1.7 4.5-9.2 9.2-9.2 9.2Z" />
          <path d="M8.5 12h2l1.2-2.2L13 14l1.1-2h1.9" />
        </svg>
      );
    case 'scroll':
      return (
        <svg {...common}>
          <path d="M8 4h11a2 2 0 0 1 2 2v1H8a2 2 0 0 0-2 2v9a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2Z" />
          <path d="M6 18h12a2 2 0 0 0 2-2V7" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M3 20h18M5 20V10M10 20V10M14 20V10M19 20V10M3 10l9-6 9 6Z" />
        </svg>
      );
  }
}
