import type { SVGProps } from 'react';

interface ComponentIconProps extends SVGProps<SVGSVGElement> {
  componentId: string;
  accentColor?: string;
}

/**
 * 24 static, editorial line-art SVG icons matching components.json.
 * Consistent strokeWidth=1.6, zero emojis, zero runtime AI generation.
 */
export function ComponentIcon({
  componentId,
  accentColor = '#1E4D3B',
  className = 'w-6 h-6',
  ...props
}: ComponentIconProps) {
  const ink = '#1A2332';

  const renderPaths = () => {
    switch (componentId) {
      case 'pencil_set':
        return (
          <>
            <path d="M5 19l2-5L16.5 4.5a1.5 1.5 0 0 1 2.1 2.1L9 16l-4 3z" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <path d="M14.5 6.5l2.5 2.5" stroke={ink} />
            <rect x="13" y="15" width="6" height="4" rx="0.5" stroke={ink} />
          </>
        );
      case 'notebook':
        return (
          <>
            <rect x="5" y="3" width="14" height="18" rx="1" fill={accentColor} fillOpacity="0.14" stroke={accentColor} />
            <path d="M8 3v18M11 8h5M11 12h5M11 16h3" stroke={ink} />
          </>
        );
      case 'crayon_box':
        return (
          <>
            <rect x="4" y="10" width="16" height="10" rx="1" fill={accentColor} fillOpacity="0.12" stroke={ink} />
            <path d="M7 10V6l1-2 1 2v4M11 10V5l1-2 1 2v5M15 10V6l1-2 1 2v4" stroke={accentColor} />
          </>
        );
      case 'backpack':
        return (
          <>
            <path d="M9 6V5a3 3 0 0 1 6 0v1" stroke={ink} />
            <rect x="5" y="6" width="14" height="14" rx="2" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <rect x="8" y="12" width="8" height="5" rx="0.8" stroke={ink} />
            <path d="M8 14h8" stroke={ink} />
          </>
        );
      case 'water_bottle':
        return (
          <>
            <path d="M9 3h6v3H9z" stroke={ink} />
            <path d="M8 6h8l1 3v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9l1-3z" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <path d="M9 12h6M9 16h6" stroke={ink} />
          </>
        );
      case 'eraser_sharpener':
        return (
          <>
            <path d="M4 15l5-5 5 5-5 5-5-5z" fill={accentColor} fillOpacity="0.15" stroke={ink} />
            <rect x="13" y="6" width="7" height="8" rx="1" stroke={accentColor} />
            <circle cx="16.5" cy="10" r="1.5" stroke={ink} />
          </>
        );
      case 'story_book':
        return (
          <>
            <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 21V5.5z" fill={accentColor} fillOpacity="0.14" stroke={ink} />
            <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 21V5.5z" stroke={ink} />
            <path d="M15 7h2.5M15 10h2.5" stroke={accentColor} />
          </>
        );
      case 'dictionary':
        return (
          <>
            <rect x="5" y="3" width="14" height="18" rx="1" fill={accentColor} fillOpacity="0.12" stroke={ink} />
            <path d="M9 15l3-8 3 8M10 13h4" stroke={accentColor} />
            <path d="M5 18h14" stroke={ink} />
          </>
        );
      case 'comic_atlas':
        return (
          <>
            <rect x="4" y="4" width="16" height="16" rx="1" stroke={ink} />
            <path d="M12 4v16M4 12h16" stroke={ink} />
            <circle cx="8" cy="8" r="1.5" fill={accentColor} stroke={accentColor} />
            <path d="M15 15l2 2" stroke={accentColor} />
          </>
        );
      case 'book_stack':
        return (
          <>
            <rect x="4" y="15" width="16" height="4" rx="0.5" fill={accentColor} fillOpacity="0.2" stroke={accentColor} />
            <rect x="5" y="10" width="14" height="4" rx="0.5" stroke={ink} />
            <rect x="6" y="5" width="12" height="4" rx="0.5" fill={accentColor} fillOpacity="0.12" stroke={accentColor} />
          </>
        );
      case 'encyclopedia':
        return (
          <>
            <rect x="4" y="4" width="4" height="16" stroke={ink} />
            <rect x="10" y="4" width="4" height="16" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <rect x="16" y="4" width="4" height="16" stroke={ink} />
            <path d="M5 8h2M11 8h2M17 8h2" stroke={ink} />
          </>
        );
      case 'microscope':
        return (
          <>
            <path d="M6 20h12M9 20v-2h6v2" stroke={ink} />
            <path d="M12 4l3 2-3.5 6-3-2L12 4z" fill={accentColor} fillOpacity="0.2" stroke={accentColor} />
            <path d="M14 9a5 5 0 0 1 1 9M7 15h6" stroke={ink} />
          </>
        );
      case 'globe':
        return (
          <>
            <circle cx="12" cy="10" r="6" fill={accentColor} fillOpacity="0.14" stroke={accentColor} />
            <path d="M6 10h12M12 4a9 9 0 0 1 0 12M12 4a9 9 0 0 0 0 12" stroke={ink} />
            <path d="M8 20h8M12 16v4" stroke={ink} />
          </>
        );
      case 'math_kit':
        return (
          <>
            <path d="M5 19L19 5v14H5z" fill={accentColor} fillOpacity="0.12" stroke={ink} />
            <path d="M12 19v-2M15 19v-2M19 12h-2M19 15h-2" stroke={accentColor} />
            <circle cx="8" cy="8" r="2" stroke={accentColor} />
          </>
        );
      case 'chemistry_flask':
        return (
          <>
            <path d="M9 3h6M10 3v5l-4.5 9a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L14 8V3" stroke={ink} />
            <path d="M7.5 14h9l1.2 3.2A1 1 0 0 1 16.8 19H7.2a1 1 0 0 1-.9-1.8L7.5 14z" fill={accentColor} fillOpacity="0.2" stroke={accentColor} />
          </>
        );
      case 'solar_system':
        return (
          <>
            <circle cx="12" cy="12" r="2.8" fill={accentColor} fillOpacity="0.25" stroke={accentColor} />
            <ellipse cx="12" cy="12" rx="8.5" ry="4" stroke={ink} />
            <circle cx="19" cy="10.5" r="1.2" fill={ink} />
            <circle cx="5.5" cy="13.5" r="1" fill={accentColor} />
          </>
        );
      case 'robot_kit':
        return (
          <>
            <path d="M12 3v3" stroke={ink} />
            <rect x="5" y="6" width="14" height="11" rx="1.5" fill={accentColor} fillOpacity="0.14" stroke={accentColor} />
            <circle cx="9.5" cy="11" r="1.2" fill={ink} />
            <circle cx="14.5" cy="11" r="1.2" fill={ink} />
            <path d="M9 14.5h6M8 17v3M16 17v3" stroke={ink} />
          </>
        );
      case 'paint_palette':
        return (
          <>
            <path d="M12 4a8 8 0 1 0 0 16h1.5a2 2 0 0 0 0-4h-.5a2 2 0 0 1 0-4h3a4 4 0 0 0 4-4A4 4 0 0 0 16 4h-4z" fill={accentColor} fillOpacity="0.12" stroke={ink} />
            <circle cx="8.5" cy="10" r="1" fill={accentColor} />
            <circle cx="11.5" cy="7.5" r="1" fill="#C84B31" />
            <circle cx="15" cy="8.5" r="1" fill={ink} />
          </>
        );
      case 'recorder_flute':
        return (
          <>
            <path d="M5 17L17 5l2 2L7 19l-2-2z" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <circle cx="10.5" cy="13.5" r="0.7" fill={ink} />
            <circle cx="12.5" cy="11.5" r="0.7" fill={ink} />
            <circle cx="14.5" cy="9.5" r="0.7" fill={ink} />
          </>
        );
      case 'sports_ball':
        return (
          <>
            <circle cx="12" cy="12" r="8" fill={accentColor} fillOpacity="0.14" stroke={ink} />
            <path d="M4.5 12h15M12 4v16M6.5 6.5c3 2.5 3 8.5 0 11M17.5 6.5c-3 2.5-3 8.5 0 11" stroke={accentColor} />
          </>
        );
      case 'study_desk':
        return (
          <>
            <rect x="3" y="8" width="18" height="3" fill={accentColor} fillOpacity="0.18" stroke={accentColor} />
            <path d="M5 11v9M19 11v9M14 11v6h5" stroke={ink} />
            <path d="M8 14h4v6M8 17h4" stroke={ink} />
          </>
        );
      case 'smart_board':
        return (
          <>
            <rect x="3" y="4" width="18" height="12" rx="1" fill={accentColor} fillOpacity="0.14" stroke={accentColor} />
            <path d="M6 8h7M6 11h10M8 16l-2 4M16 16l2 4" stroke={ink} />
          </>
        );
      case 'bookshelf':
        return (
          <>
            <rect x="4" y="3" width="16" height="18" rx="1" fill={accentColor} fillOpacity="0.14" stroke={accentColor} />
            <path d="M4 9h16M4 15h16" stroke={ink} />
            <path d="M7 5v4M10 5v4M14 5v4M8 11v4M12 11v4M16 11v4M7 17v4M11 17v4" stroke={accentColor} />
          </>
        );
      case 'reading_corner':
        return (
          <>
            <path d="M4 19h16" stroke={ink} />
            <path d="M6 19v-4a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4" fill={accentColor} fillOpacity="0.16" stroke={accentColor} />
            <path d="M12 4v5M9 7l3-3 3 3" stroke={ink} />
          </>
        );
      default:
        return <rect x="4" y="4" width="16" height="16" stroke={ink} />;
    }
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {renderPaths()}
    </svg>
  );
}
