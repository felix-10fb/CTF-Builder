import React from 'react';

export const SUIT_HEX: Record<string, { body: string; shade: string }> = {
  red: { body: '#e53935', shade: '#9e1c1a' },
  blue: { body: '#1e88e5', shade: '#10508c' },
  lime: { body: '#43a047', shade: '#246627' },
  cyan: { body: '#00acc1', shade: '#006a78' },
  yellow: { body: '#fdd835', shade: '#b5930b' },
  purple: { body: '#8e24aa', shade: '#541266' },
  orange: { body: '#fb8c00', shade: '#a65700' },
  pink: { body: '#ec407a', shade: '#9e1b49' },
  coral: { body: '#ff7043', shade: '#b53f1b' },
  teal: { body: '#26a69a', shade: '#14665e' },
};

export function getSuitHex(color: string): string {
  return SUIT_HEX[color]?.body ?? '#5ce1e6';
}

interface CrewAvatarProps {
  color?: string;
  size?: number;
  title?: string;
  badge?: 'commander' | 'crown' | null;
}

export function CrewAvatar({ color = 'cyan', size = 34, title, badge = null }: CrewAvatarProps) {
  const palette = SUIT_HEX[color] ?? SUIT_HEX.cyan;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title ?? `${color} crewmate avatar`}
      style={{ flexShrink: 0, display: 'inline-block' }}
    >
      {/* Oxygen backpack */}
      <rect
        x="7"
        y="22"
        width="13"
        height="24"
        rx="6"
        fill={palette.shade}
        stroke="#060a12"
        strokeWidth="3.5"
      />
      {/* Capsule legs + torso */}
      <path
        d="M17 24 C17 11, 27 7, 35 7 C44 7, 52 12, 52 24 L52 46 C52 50, 49 54, 45 54 L41 54 C38 54, 37 51, 37 48 L30 48 C30 51, 29 54, 26 54 L22 54 C19 54, 17 50, 17 46 Z"
        fill={palette.body}
        stroke="#060a12"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      {/* Lower hull shading */}
      <path
        d="M19 37 C25 41, 43 41, 50 36 L50 46 C50 49, 48 52, 45 52 L41 52 C39 52, 38 49, 38 46 L29 46 C29 49, 28 52, 26 52 L22 52 C20 52, 19 49, 19 46 Z"
        fill={palette.shade}
        opacity="0.45"
      />
      {/* Helmet Visor */}
      <rect
        x="28"
        y="17"
        width="26"
        height="15"
        rx="7.5"
        fill="#7be7ee"
        stroke="#060a12"
        strokeWidth="3.2"
      />
      {/* Visor specular glint */}
      <rect x="33" y="20" width="14" height="4.2" rx="2.1" fill="#e6fcff" opacity="0.9" />
      {badge === 'commander' && (
        <polygon
          points="35,2 39,8 46,6 42,12 28,12 24,6 31,8"
          fill="#ffb020"
          stroke="#060a12"
          strokeWidth="2.2"
        />
      )}
      {badge === 'crown' && (
        <circle cx="51" cy="11" r="6" fill="#ffb020" stroke="#060a12" strokeWidth="2.5" />
      )}
    </svg>
  );
}
