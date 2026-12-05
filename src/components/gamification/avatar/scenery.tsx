import type { ReactNode } from "react";
import { lineColor } from "../../../lib/gamification/avatarColor.ts";
import { AVATAR_VIEW, ringGeometry } from "../../../lib/gamification/avatarGeometry.ts";

/**
 * Точки, равномерно расставленные по кольцу рамки (круг или скруглённая карточка):
 * по ним рисуются узлы «цепной реакции». Возвращает `[x, y]` в системе 200×200.
 */
export function ringPoints(shape: "circle" | "card", center: number, count: number): Array<[number, number]> {
  const ring = ringGeometry(shape, center);
  if (ring.kind === "circle") {
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
      return [AVATAR_VIEW / 2 + Math.cos(angle) * ring.r, AVATAR_VIEW / 2 + Math.sin(angle) * ring.r] as [number, number];
    });
  }
  const { offset, size, rx } = ring;
  const straight = size - rx * 2;
  const arc = (Math.PI / 2) * rx;
  const total = straight * 4 + arc * 4;
  return Array.from({ length: count }, (_, i) => {
    let d = (i / count) * total;
    const start = offset + rx;
    const end = offset + size - rx;
    const corners: Array<[number, number, number]> = [[end, offset + rx, -Math.PI / 2], [end, end, 0], [start, end, Math.PI / 2], [start, start, Math.PI]];
    const edges: Array<[number, number, number, number]> = [[start, offset, end, offset], [offset + size, start, offset + size, end], [end, offset + size, start, offset + size], [offset, end, offset, start]];
    for (let side = 0; side < 4; side += 1) {
      if (d <= straight) {
        const [x1, y1, x2, y2] = edges[side];
        const t = straight ? d / straight : 0;
        return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as [number, number];
      }
      d -= straight;
      if (d <= arc) {
        const [cx, cy, a0] = corners[side];
        const angle = a0 + (d / arc) * (Math.PI / 2);
        return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * rx] as [number, number];
      }
      d -= arc;
    }
    return [start, offset] as [number, number];
  });
}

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
export function Background({ id, uid, animated = false }: { id: string; uid: string; animated?: boolean }): ReactNode {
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
    case "bg-storm": {
      const bolt = "M118 4 L98 52 H114 L96 98 L134 40 H116 L130 4 Z";
      return (
        <>
          <Sky id={`${uid}-sky`} stops={[[0, "#141a33"], [0.55, "#2b3a5e"], [1, "#3f5a6e"]]} />
          <g fill="#4a5578" opacity="0.9">
            <circle cx="30" cy="22" r="22" /><circle cx="62" cy="14" r="26" /><circle cx="104" cy="20" r="24" /><circle cx="150" cy="12" r="28" /><circle cx="186" cy="26" r="22" />
          </g>
          <g fill="#2e3857"><circle cx="46" cy="30" r="16" /><circle cx="126" cy="30" r="18" /><circle cx="170" cy="34" r="14" /></g>
          <g>
            <path d={bolt} fill="#fff7c2" stroke="#ffd23f" strokeWidth="2" strokeLinejoin="round" />
            {animated && <animate attributeName="opacity" values="0.15;0.15;1;0.3;1;0.15;0.15" keyTimes="0;0.55;0.58;0.62;0.66;0.74;1" dur="4.2s" repeatCount="indefinite" />}
          </g>
          <g stroke="#a9c8ff" strokeWidth="1.2" strokeLinecap="round" opacity="0.5">
            {Array.from({ length: 16 }, (_, i) => {
              const x = (i * 29 + 7) % 200;
              const y = (i * 53) % 120 + 40;
              return <path key={i} d={`M${x} ${y} l-5 14`} />;
            })}
            {animated && <animateTransform attributeName="transform" type="translate" values="0 -12;-6 14" dur="0.7s" repeatCount="indefinite" />}
          </g>
          <Pines trees={FAR_TREES} fill="#1a2d3d" />
          <Pines trees={NEAR_TREES} fill="#0b1822" />
        </>
      );
    }
    case "bg-prism": {
      const colors = ["#ff3b3b", "#ff9a3b", "#ffe03b", "#4cd964", "#3bb8ff", "#4a5cff", "#a64aff"];
      return (
        <>
          <radialGradient id={`${uid}-void`} cx="0.5" cy="0.4" r="0.8">
            <stop offset="0" stopColor="#1d3a6e" /><stop offset="1" stopColor="#081326" />
          </radialGradient>
          <rect width="200" height="200" fill={`url(#${uid}-void)`} />
          <path d="M0 74 L50 66" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.95" />
          <g strokeLinecap="round" strokeWidth="3.4">
            {colors.map((color, i) => (
              <path key={color} d={`M74 68 L200 ${28 + i * 17}`} stroke={color} opacity="0.85" />
            ))}
            {animated && <animate attributeName="opacity" values="0.7;1;0.7" dur="3s" repeatCount="indefinite" />}
          </g>
          <path d="M58 30 L92 90 H24 Z" fill="#cfe6ff" fillOpacity="0.28" stroke="#e8f3ff" strokeWidth="2.6" strokeLinejoin="round" />
          <path d="M58 40 L40 80 H52 Z" fill="#ffffff" fillOpacity="0.35" />
          <g fill="#fff"><circle cx="20" cy="150" r="1.4" /><circle cx="170" cy="170" r="1.6" /><circle cx="120" cy="186" r="1.2" /><circle cx="180" cy="14" r="1.4" /></g>
        </>
      );
    }
    case "bg-horizon": {
      return (
        <>
          <rect width="200" height="200" fill="#05060f" />
          <g fill="#fff">
            {[[18, 22, 1.4], [150, 16, 1.2], [182, 70, 1.6], [28, 120, 1.1], [172, 150, 1.3], [110, 8, 1], [60, 176, 1.2], [140, 188, 1]].map(([x, y, r]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r={r}>
                {animated && <animate attributeName="opacity" values="0.4;1;0.4" dur={`${2 + (x % 3)}s`} repeatCount="indefinite" />}
              </circle>
            ))}
          </g>
          <radialGradient id={`${uid}-lens`} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0.55" stopColor="#000" stopOpacity="1" /><stop offset="1" stopColor="#3a1a6a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-disc`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ff401c" stopOpacity="0" /><stop offset="0.3" stopColor="#ff8a3b" /><stop offset="0.5" stopColor="#fff2c8" /><stop offset="0.7" stopColor="#ff8a3b" /><stop offset="1" stopColor="#ff401c" stopOpacity="0" />
          </linearGradient>
          <g transform="translate(150 54) rotate(-20)">
            <circle r="40" fill={`url(#${uid}-lens)`} />
            <ellipse rx="52" ry="12" fill="none" stroke={`url(#${uid}-disc)`} strokeWidth="7" />
            <ellipse rx="40" ry="8.5" fill="none" stroke="#ffb86b" strokeWidth="1.6" strokeDasharray="5 9" opacity="0.9">
              {animated && <animate attributeName="stroke-dashoffset" from="0" to="-28" dur="2.4s" repeatCount="indefinite" />}
            </ellipse>
            <circle r="21" fill="#000" stroke="#ffd9a0" strokeWidth="1.4" />
            <path d="M-52 -2 C-30 -22 30 -22 52 -2" fill="none" stroke="#fff2c8" strokeWidth="2" opacity="0.8" />
          </g>
        </>
      );
    }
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
export function Companion({ id, animated = false }: { id: string; animated?: boolean }): ReactNode {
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
    case "companion-cradle": {
      // Колыбель Ньютона: крайний шар отклонён; в живом режиме удар передаётся по цепочке.
      const xs = [-13.6, -6.8, 0, 6.8, 13.6];
      const swing = (x: number, values: string) => (
        <g>
          <path d={`M${x} -13 L${x} 7`} stroke="#8a8f98" strokeWidth="1" />
          <circle cx={x} cy="9.6" r="3.4" fill="#cfd6e4" stroke={lineColor("#cfd6e4")} strokeWidth="1.4" />
          {animated && <animateTransform attributeName="transform" type="rotate" values={values.split(";").map((angle) => `${angle} ${x} -13`).join(";")} keyTimes="0;0.25;0.5;0.75;1" dur="2s" repeatCount="indefinite" />}
        </g>
      );
      return disc(158, 156, (
        <>
          <path d="M-18 -13 H18" stroke="#7a4a24" strokeWidth="2.6" strokeLinecap="round" />
          {xs.slice(1, 4).map((x) => (
            <g key={x}>
              <path d={`M${x} -13 L${x} 7`} stroke="#8a8f98" strokeWidth="1" />
              <circle cx={x} cy="9.6" r="3.4" fill="#cfd6e4" stroke={lineColor("#cfd6e4")} strokeWidth="1.4" />
            </g>
          ))}
          <g transform={animated ? undefined : `rotate(-32 ${xs[0]} -13)`}>{swing(xs[0], "-32;0;0;0;-32")}</g>
          <g>{swing(xs[4], "0;0;32;0;0")}</g>
        </>
      ));
    }
    case "companion-blackhole":
      return (
        <g transform="translate(158 154)">
          <path d="M-12 12 C-34 22 -34 40 -50 36" fill="none" stroke="#c0392b" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="1 0" />
          <circle r="22" fill="#10121f" stroke="#7a4a24" strokeWidth="2.4" />
          <g transform="rotate(-20)">
            <ellipse rx="19" ry="5.4" fill="none" stroke="#ff8a3b" strokeWidth="3" />
            <ellipse rx="19" ry="5.4" fill="none" stroke="#fff2c8" strokeWidth="1.2" strokeDasharray="4 8">
              {animated && <animate attributeName="stroke-dashoffset" from="0" to="-24" dur="1.8s" repeatCount="indefinite" />}
            </ellipse>
          </g>
          <circle r="8.5" fill="#000" stroke="#ffd9a0" strokeWidth="1.2" />
          <rect x="-9" y="9" width="8" height="4" rx="1.5" fill="#e0493a" stroke="#7d1f16" strokeWidth="1" transform="rotate(-30 -5 11)" />
        </g>
      );
    default:
      return null;
  }
}

export function Frame({ id, uid, shape, animated = false }: { id: string; uid: string; shape: "circle" | "card"; animated?: boolean }): ReactNode {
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
    case "frame-victory-arc": {
      const bolts = shape === "circle" ? [[32, 32, -135], [168, 32, -45], [32, 168, 135], [168, 168, 45]] : [[13, 13, -135], [187, 13, -45], [13, 187, 135], [187, 187, 45]];
      return (
        <>
          <defs>
            <linearGradient id={`${uid}-arc`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#dff0ff" /><stop offset="0.5" stopColor="#6aa8ff" /><stop offset="1" stopColor="#ffd23f" />
            </linearGradient>
          </defs>
          {outline({ stroke: "#1d3f8a", strokeWidth: 8 })}
          {outline({ stroke: `url(#${uid}-arc)`, strokeWidth: 3.4 }, 4)}
          {outline({ stroke: "#ffffff", strokeWidth: 2.4, strokeDasharray: "2 12", strokeLinecap: "round" }, 4)}
          {bolts.map(([x, y, angle]) => (
            <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${angle + 90}) scale(1.3)`}>
              <path d="M0 -9 L-4.4 1 H-0.4 L-2.4 9.4 L5 -2 H0.8 Z" fill="#ffe27a" stroke="#b8761c" strokeWidth="1.2" strokeLinejoin="round">
                {animated && <animate attributeName="opacity" values="1;0.35;1" dur="1.1s" repeatCount="indefinite" begin={`${(x + y) % 5 / 5}s`} />}
              </path>
            </g>
          ))}
        </>
      );
    }
    case "frame-chain": {
      const nodes = ringPoints(shape, 9, 16);
      return (
        <>
          <defs>
            <linearGradient id={`${uid}-chain`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff9a3b" /><stop offset="0.5" stopColor="#ff401c" /><stop offset="1" stopColor="#ffd23f" />
            </linearGradient>
          </defs>
          {outline({ stroke: "#3a1410", strokeWidth: 6 }, 9)}
          {outline({ stroke: `url(#${uid}-chain)`, strokeWidth: 2.2 }, 9)}
          {nodes.map(([x, y], index) => (
            <g key={index}>
              <circle cx={x} cy={y} r={index % 2 ? 4.2 : 6} fill={index % 2 ? "#e8eef7" : "#ff6a3d"} stroke={index % 2 ? "#5a6a85" : "#7d1f16"} strokeWidth="1.6">
                {animated && <animate attributeName="r" values={index % 2 ? "4.2;5.2;4.2" : "6;7.4;6"} dur="1.6s" begin={`${index * 0.1}s`} repeatCount="indefinite" />}
              </circle>
            </g>
          ))}
        </>
      );
    }
    default:
      return null;
  }
}
