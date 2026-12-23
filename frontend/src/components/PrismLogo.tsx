import React from 'react';

interface PrismLogoProps {
  size?: number;
  className?: string;
}

export const PrismLogo: React.FC<PrismLogoProps> = ({ size = 36, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="prism-bg" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0F172A" />
        <stop offset="100%" stopColor="#1E293B" />
      </linearGradient>
      <linearGradient id="prism-left" x1="20" y1="8" x2="10" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#6366F1" />
      </linearGradient>
      <linearGradient id="prism-right" x1="20" y1="8" x2="30" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#A78BFA" />
        <stop offset="100%" stopColor="#EC4899" />
      </linearGradient>
      <linearGradient id="prism-base" x1="10" y1="30" x2="30" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#4F46E5" />
        <stop offset="100%" stopColor="#9333EA" />
      </linearGradient>
    </defs>

    {/* Rounded dark obsidian tile */}
    <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#prism-bg)" />

    {/* Faceted geometric 3D prism */}
    <polygon points="20,8 9.5,29.5 20,24.5" fill="url(#prism-left)" />
    <polygon points="20,8 30.5,29.5 20,24.5" fill="url(#prism-right)" fillOpacity="0.92" />
    <polygon points="9.5,29.5 20,24.5 30.5,29.5" fill="url(#prism-base)" fillOpacity="0.85" />

    {/* Crisp top highlight edge */}
    <path
      d="M20 8L9.5 29.5L30.5 29.5L20 8Z"
      stroke="white"
      strokeOpacity="0.35"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <path
      d="M20 8V24.5"
      stroke="white"
      strokeOpacity="0.55"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);
