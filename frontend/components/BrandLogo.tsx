"use client";

interface BrandLogoProps {
  size?: number;
  isVip?: boolean;
}

export function BrandLogo({ size = 34, isVip = false }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="brand-logo-svg"
    >
      <rect width="64" height="64" rx="14" fill="#0d1014" />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="12.5"
        stroke={isVip ? "#f0c44d" : "rgba(164, 235, 103, 0.45)"}
        strokeWidth="2.2"
      />
      <polygon
        points="32,42 52,49.5 32,57 12,49.5"
        fill="#161b22"
        stroke={isVip ? "#f0c44d" : "#a4eb67"}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <polygon points="32,42 42,45.8 32,49.5 22,45.8" fill="#27303c" />
      <rect x="21" y="34.5" width="22" height="6.5" rx="3" fill="#f0c44d" />
      <path
        d="M22.5 34.5L17.5 21L27 25.5L32 14L37 25.5L46.5 21L41.5 34.5Z"
        fill="#f3f4ef"
        stroke="#f0c44d"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <rect x="30.5" y="7" width="3" height="7.5" rx="1" fill="#a4eb67" />
      <rect x="28" y="9.2" width="8" height="3" rx="1" fill="#a4eb67" />
    </svg>
  );
}
