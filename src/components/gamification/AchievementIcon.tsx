import type { ReactNode } from "react";

/**
 * Значки достижений в линейном стиле: один цвет линии (`currentColor`) и один акцент (`--orange`).
 * Ключи совпадают с `AchievementDef.icon` из `src/data/achievements.ts`.
 */
const ART: Record<string, ReactNode> = {
  spark: (
    <>
      <path d="M24 5 L27.5 20.5 L43 24 L27.5 27.5 L24 43 L20.5 27.5 L5 24 L20.5 20.5 Z" className="ach-accent" />
      <circle cx="38" cy="9" r="1.8" />
      <circle cx="9" cy="38" r="1.4" />
    </>
  ),
  storm: (
    <>
      <path d="M13 28 H34 A7 7 0 0 0 33 14 A10 10 0 0 0 14 17 A6 6 0 0 0 13 28 Z" />
      <path d="M25 24 L20 33 H25 L22 43 L31 30 H26 Z" className="ach-accent" />
    </>
  ),
  cradle: (
    <>
      <path d="M6 8 H42" />
      <path d="M16 8 V28 M22 8 V28 M28 8 V28 M34 8 V28" />
      <circle cx="16" cy="32" r="4" />
      <circle cx="22" cy="32" r="4" />
      <circle cx="28" cy="32" r="4" />
      <path d="M13 8 L5 25" />
      <circle cx="4" cy="29" r="4" className="ach-accent" />
    </>
  ),
  prism: (
    <>
      <path d="M24 9 L39 36 H9 Z" />
      <path d="M4 25 L19 25" />
      <path d="M30 27 L44 21 M31 30 L44 28 M32 33 L44 35" className="ach-accent" />
    </>
  ),
  chain: (
    <>
      <circle cx="24" cy="24" r="5" className="ach-accent" />
      <path d="M24 19 V8 M28.5 26.5 L38 32 M19.5 26.5 L10 32" />
      <circle cx="24" cy="6" r="3" />
      <circle cx="40" cy="33" r="3" />
      <circle cx="8" cy="33" r="3" />
    </>
  ),
  horizon: (
    <>
      <circle cx="24" cy="24" r="8" fill="currentColor" />
      <ellipse cx="24" cy="24" rx="19" ry="6.5" transform="rotate(-18 24 24)" className="ach-accent" />
      <ellipse cx="24" cy="24" rx="14" ry="4" transform="rotate(-18 24 24)" />
    </>
  ),
  target: (
    <>
      <circle cx="22" cy="26" r="16" />
      <circle cx="22" cy="26" r="9" />
      <circle cx="22" cy="26" r="2.5" className="ach-accent" />
      <path d="M22 26 L40 8 M34 8 H40 V14" className="ach-accent" />
    </>
  ),
  bolt: <path d="M27 4 L12 27 H23 L19 44 L36 20 H25 Z" className="ach-accent" />,
  dice: (
    <>
      <rect x="9" y="9" width="30" height="30" rx="5" />
      <circle cx="17" cy="17" r="2.2" fill="currentColor" />
      <circle cx="31" cy="17" r="2.2" fill="currentColor" />
      <circle cx="24" cy="24" r="2.2" className="ach-accent" />
      <circle cx="17" cy="31" r="2.2" fill="currentColor" />
      <circle cx="31" cy="31" r="2.2" fill="currentColor" />
    </>
  ),
};

export function AchievementIcon({ icon, size = 48, label }: { icon: string; size?: number | string; label?: string }) {
  return (
    <svg
      className="achievement-icon"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {ART[icon] ?? ART.spark}
    </svg>
  );
}
