import type { ReactNode } from "react";
import { lineColor } from "../../../lib/gamification/avatarColor.ts";
import { AVATAR_VIEW, ringGeometry } from "../../../lib/gamification/avatarGeometry.ts";

/** Сосна из трёх ярусов: `x` — ось, `base` — низ ствола, `s` — масштаб. */
function pinePath(x: number, base: number, s: number): string {
  const p = (dx: number, dy: number) => `${(x + dx * s).toFixed(1)} ${(base - dy * s).toFixed(1)}`;
  return [
    `M${p(0, 66)} L${p(-13, 42)} L${p(13, 42)} Z`,
    `M${p(0, 52)} L${p(-17, 24)} L${p(17, 24)} Z`,
    `M${p(0, 36)} L${p(-21, 6)} L${p(21, 6)} Z`,
    `M${p(-3, 6)} L${p(3, 6)} L${p(3, -4)} L${p(-3, -4)} Z`,
  ].join(" ");
}

function Pines({ trees, fill }: { trees: [number, number, number][]; fill: string }): ReactNode {
  return (
    <g fill={fill}>
      {trees.map(([x, base, s]) => <path key={`${x}-${base}`} d={pinePath(x, base, s)} />)}
    </g>
  );
}

const FAR_TREES: [number, number, number][] = [[10, 206, 1.15], [38, 210, 1.3], [64, 204, 0.9], [138, 204, 0.95], [166, 210, 1.3], [192, 206, 1.15]];
const NEAR_TREES: [number, number, number][] = [[-4, 214, 1.6], [24, 216, 1.45], [176, 216, 1.45], [204, 214, 1.6]];

function Sky({ id, stops }: { id: string; stops: [number, string][] }): ReactNode {
  return (
    <>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        {stops.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />)}
      </linearGradient>
      <rect width="200" height="200" fill={`url(#${id})`} />
    </>
  );
}

/** Тёплые «осенне-лесные» фоны; их яркость спокойнее персонажа, чтобы лицо читалось первым. */
export function Background({ id, uid }: { id: string; uid: string }): ReactNode {
  switch (id) {
    case "bg-shack": {
      const planks = Array.from({ length: 9 }, (_, i) => i);
      return (
        <>
          <rect width="200" height="200" fill="#b17a45" />
          {planks.map((i) => (
            <rect key={i} x={i * 24 - 4} width="24" height="200" fill={i % 2 ? "#a56f3b" : "#b9824c"} />
          ))}
          <g stroke="#6a4220" strokeWidth="1.8" opacity="0.8">
            {planks.map((i) => <path key={i} d={`M${i * 24 - 4} 0 V200`} />)}
          </g>
          <g fill="none" stroke="#7a4d26" strokeWidth="1.4" opacity="0.7">
            <ellipse cx="36" cy="150" rx="4" ry="6" /><ellipse cx="156" cy="34" rx="3.4" ry="5.4" /><ellipse cx="116" cy="178" rx="3" ry="4.6" />
          </g>
          <radialGradient id={`${uid}-shack`} cx="0.5" cy="0.5" r="0.75">
            <stop offset="0.5" stopColor="#3d2410" stopOpacity="0" />
            <stop offset="1" stopColor="#3d2410" stopOpacity="0.42" />
          </radialGradient>
          <rect width="200" height="200" fill={`url(#${uid}-shack)`} />
        </>
      );
    }
    case "bg-grid":
      return (
        <>
          <rect width="200" height="200" fill="#ecdcb4" />
          <pattern id={`${uid}-grid`} width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" stroke="#a98a52" strokeOpacity="0.4" strokeWidth="1" />
          </pattern>
          <rect width="200" height="200" fill={`url(#${uid}-grid)`} />
          <g fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fill="#7a5320" opacity="0.55">
            <text x="14" y="36" fontSize="17" transform="rotate(-8 14 36)">F = ma</text>
            <text x="126" y="188" fontSize="15" transform="rotate(6 126 188)">v = s / t</text>
          </g>
          <radialGradient id={`${uid}-paper`} cx="0.5" cy="0.5" r="0.75">
            <stop offset="0.55" stopColor="#a8742c" stopOpacity="0" />
            <stop offset="1" stopColor="#a8742c" stopOpacity="0.45" />
          </radialGradient>
          <rect width="200" height="200" fill={`url(#${uid}-paper)`} />
        </>
      );
    case "bg-sunset":
      return (
        <>
          <Sky id={`${uid}-sky`} stops={[[0, "#ffb86b"], [0.5, "#d9607a"], [1, "#5b3b78"]]} />
          <circle cx="146" cy="104" r="26" fill="#ffe7a8" opacity="0.8" />
          <Pines trees={FAR_TREES} fill="#6b3f6e" />
          <Pines trees={NEAR_TREES} fill="#3a2650" />
        </>
      );
    case "bg-night":
      return (
        <>
          <Sky id={`${uid}-sky`} stops={[[0, "#10243f"], [0.7, "#1b4f5c"], [1, "#1f6a6a"]]} />
          {[[24, 26, 1.5], [60, 14, 1.1], [176, 20, 1.6], [128, 12, 1.1], [18, 78, 1.2], [188, 86, 1.1], [90, 24, 1]].map(([x, y, r]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff7d6" />
          ))}
          <circle cx="154" cy="46" r="15" fill="#fdf3c8" />
          <g fill="#e6d9a6"><circle cx="149" cy="42" r="3.2" /><circle cx="159" cy="52" r="2.4" /><circle cx="160" cy="40" r="1.8" /></g>
          <Pines trees={FAR_TREES} fill="#14414a" />
          <Pines trees={NEAR_TREES} fill="#0c2a2e" />
          <g fill="#ffe27a">
            {[[34, 138], [168, 128], [52, 168], [150, 170]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />)}
          </g>
        </>
      );
    case "bg-cipher": {
      const ticks = Array.from({ length: 24 }, (_, i) => i);
      return (
        <>
          <radialGradient id={`${uid}-cipher`} cx="0.5" cy="0.46" r="0.7">
            <stop offset="0" stopColor="#6a45a0" />
            <stop offset="1" stopColor="#24143f" />
          </radialGradient>
          <rect width="200" height="200" fill={`url(#${uid}-cipher)`} />
          <g fill="none" stroke="#f0c75e" strokeLinecap="round">
            <circle cx="100" cy="92" r="92" strokeWidth="1.6" />
            <circle cx="100" cy="92" r="78" strokeWidth="1.2" />
            <circle cx="100" cy="92" r="64" strokeWidth="1.2" opacity="0.7" />
            {ticks.map((i) => {
              const a = (i / 24) * Math.PI * 2;
              return <path key={i} d={`M${100 + Math.cos(a) * 78} ${92 + Math.sin(a) * 78} L${100 + Math.cos(a) * 92} ${92 + Math.sin(a) * 92}`} strokeWidth="1.4" />;
            })}
            {ticks.filter((i) => i % 3 === 0).map((i) => {
              const a = ((i + 1.5) / 24) * Math.PI * 2;
              const x = 100 + Math.cos(a) * 71;
              const y = 92 + Math.sin(a) * 71;
              return i % 6 === 0
                ? <path key={i} d={`M${x} ${y - 4} L${x + 4} ${y + 3} L${x - 4} ${y + 3} Z`} strokeWidth="1.4" />
                : <circle key={i} cx={x} cy={y} r="3" strokeWidth="1.4" />;
            })}
          </g>
        </>
      );
    }
    case "bg-aurora":
      return (
        <>
          <Sky id={`${uid}-sky`} stops={[[0, "#0b1e33"], [0.6, "#0f6b6b"], [1, "#1fbf9a"]]} />
          <path d="M0 74 C40 34 80 104 120 64 S180 44 200 64 V104 C170 84 130 124 90 94 S30 64 0 104 Z" fill="#7dffd0" opacity="0.3" />
          <path d="M0 46 C50 16 90 66 140 36 S190 26 200 36 V56 C160 46 130 76 80 56 S30 36 0 66 Z" fill="#a98bff" opacity="0.3" />
          <Pines trees={FAR_TREES} fill="#0e4a4c" />
          <Pines trees={NEAR_TREES} fill="#082a30" />
        </>
      );
    default:
      return (
        <>
          <Sky id={`${uid}-sky`} stops={[[0, "#f6d58a"], [0.45, "#a9c27a"], [1, "#4a7a52"]]} />
          <circle cx="152" cy="46" r="20" fill="#fff3c4" opacity="0.75" />
          <Pines trees={FAR_TREES} fill="#5f8f5a" />
          <Pines trees={NEAR_TREES} fill="#2f5a3d" />
        </>
      );
  }
}

/** Спутники — «значки» в углу на кремовом диске с коричневым контуром. */
export function Companion({ id }: { id: string }): ReactNode {
  const disc = (x: number, y: number, children: ReactNode) => (
    <g transform={`translate(${x} ${y})`}>
      <circle r="22" fill="#f6e9c8" stroke="#7a4a24" strokeWidth="2.4" />
      {children}
    </g>
  );
  switch (id) {
    case "companion-flashlight":
      return disc(40, 46, (
        <g transform="rotate(-35)">
          <path d="M6 -7 L15 -11 V11 L6 7 Z" fill="#8a8f98" stroke={lineColor("#8a8f98")} strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="-13" y="-5.4" width="19" height="10.8" rx="2.4" fill="#f2b134" stroke={lineColor("#f2b134")} strokeWidth="1.8" />
          <path d="M-5 -5.4 V5.4" stroke={lineColor("#f2b134")} strokeWidth="1.6" />
        </g>
      ));
    case "companion-atom":
      return disc(160, 44, (
        <>
          <g fill="none" stroke="#2f6fb0" strokeWidth="2">
            <ellipse rx="16" ry="6.4" /><ellipse rx="16" ry="6.4" transform="rotate(60)" /><ellipse rx="16" ry="6.4" transform="rotate(120)" />
          </g>
          <circle r="4.2" fill="#e2873b" stroke={lineColor("#e2873b")} strokeWidth="1.6" />
        </>
      ));
    case "companion-walkie":
      return disc(40, 46, (
        <g transform="rotate(14)">
          <rect x="-2" y="-18" width="4" height="9" rx="1.4" fill="#2a2a2a" />
          <rect x="-8" y="-10" width="16" height="22" rx="3.6" fill="#4c6a3a" stroke={lineColor("#4c6a3a")} strokeWidth="1.8" />
          <g stroke={lineColor("#4c6a3a")} strokeWidth="1.4" strokeLinecap="round"><path d="M-4 -4 H4 M-4 0 H4 M-4 4 H4" /></g>
          <circle cx="4" cy="8.4" r="1.8" fill="#e0493a" />
        </g>
      ));
    case "companion-diary":
      return disc(158, 156, (
        <g transform="rotate(-8)">
          <rect x="-12" y="-15" width="24" height="30" rx="2.6" fill="#7a4a2a" stroke={lineColor("#7a4a2a")} strokeWidth="1.8" />
          <rect x="-12" y="-15" width="5" height="30" rx="2" fill="#5e3820" />
          <g fill="none" stroke="#e8b84a" strokeWidth="1.6" strokeLinejoin="round">
            <path d="M2 -7 L8 3 H-4 Z" /><circle cx="2" cy="0" r="1.8" />
          </g>
        </g>
      ));
    case "companion-drone":
      return disc(40, 46, (
        <>
          <rect x="-11" y="-4" width="22" height="12" rx="5" fill="#e8eef7" stroke={lineColor("#e8eef7")} strokeWidth="1.8" />
          <circle cx="0" cy="2" r="3.4" fill="#e0493a" stroke={lineColor("#e0493a")} strokeWidth="1.2" />
          <path d="M-18 -9 H-6 M6 -9 H18" stroke="#2f6fb0" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M-12 -9 V-4 M12 -9 V-4" stroke={lineColor("#e8eef7")} strokeWidth="1.8" />
        </>
      ));
    case "companion-cat":
      return disc(158, 156, (
        <>
          <path d="M-14 -4 L-12 -18 L-3 -10 Z M14 -4 L12 -18 L3 -10 Z" fill="#3a3340" stroke="#1d1824" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cy="2" r="15" fill="#3a3340" stroke="#1d1824" strokeWidth="1.8" />
          <ellipse cx="-6" cy="0" rx="3" ry="3.6" fill="#f5e26a" /><ellipse cx="6" cy="0" rx="3" ry="3.6" fill="#f5e26a" />
          <path d="M-6 -2 V2 M6 -2 V2" stroke="#111" strokeWidth="1.6" />
          <path d="M-2 7 L2 7 L0 9.6 Z" fill="#ff8aa8" />
          <path d="M-20 5 L-9 7 M-20 11 L-9 10 M20 5 L9 7 M20 11 L9 10" stroke="#cfd6e4" strokeWidth="1.2" strokeLinecap="round" />
        </>
      ));
    default:
      return null;
  }
}

export function Frame({ id, uid, shape }: { id: string; uid: string; shape: "circle" | "card" }): ReactNode {
  /** Кольцо концентрично обрезке: по умолчанию его внешний край лежит ровно на краю фона. */
  const outline = (props: Record<string, string | number>, center = Number(props.strokeWidth) / 2) => {
    const ring = ringGeometry(shape, center);
    return ring.kind === "circle"
      ? <circle cx={AVATAR_VIEW / 2} cy={AVATAR_VIEW / 2} r={ring.r} fill="none" {...props} />
      : <rect x={ring.offset} y={ring.offset} width={ring.size} height={ring.size} rx={ring.rx} fill="none" {...props} />;
  };
  switch (id) {
    case "frame-wood":
      return (
        <>
          {outline({ stroke: "#6a3f1d", strokeWidth: 7 })}
          {outline({ stroke: "#c98c4a", strokeWidth: 2.2, strokeDasharray: "26 5" }, 3.5)}
        </>
      );
    case "frame-plasma":
      return (
        <>
          <defs>
            <linearGradient id={`${uid}-plasma`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff401c" /><stop offset="0.5" stopColor="#ff3fa0" /><stop offset="1" stopColor="#7a5cff" />
            </linearGradient>
            <filter id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter>
          </defs>
          <g filter={`url(#${uid}-glow)`} opacity="0.9">{outline({ stroke: `url(#${uid}-plasma)`, strokeWidth: 8 })}</g>
          {outline({ stroke: `url(#${uid}-plasma)`, strokeWidth: 5 }, 4)}
        </>
      );
    case "frame-tesla":
      return (
        <>
          {outline({ stroke: "#9fd0ff", strokeWidth: 4, strokeDasharray: "12 6 3 6", strokeLinecap: "round" })}
          {outline({ stroke: "#3b6fd4", strokeWidth: 2 }, 7)}
        </>
      );
    case "frame-orbit":
      return (
        <>
          {outline({ stroke: "#639bf2", strokeWidth: 4 })}
          <circle cx="100" cy="6" r="6" fill="#ff401c" />
        </>
      );
    case "frame-gold":
      return (
        <>
          <defs>
            <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffe08a" /><stop offset="0.5" stopColor="#e0a030" /><stop offset="1" stopColor="#fff0b8" />
            </linearGradient>
          </defs>
          {outline({ stroke: `url(#${uid}-gold)`, strokeWidth: 7 })}
          {outline({ stroke: "#7a5210", strokeWidth: 1.2, strokeOpacity: 0.6 }, 10)}
        </>
      );
    default:
      return null;
  }
}
