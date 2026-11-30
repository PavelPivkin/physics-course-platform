import type { ReactNode } from "react";
import { lineColor, mixColors, noseColor } from "../../../lib/gamification/avatarColor.ts";
import { Cel, INK, LINE_W } from "./shapes.tsx";

const WHITE = "#fffaf0";

interface HeadSpec {
  d: string;
  earX: number;
  earY: number;
}

const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy} A${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A${rx} ${ry} 0 1 1 ${cx - rx} ${cy} Z`;

/** Контрастные простые формы: круг, овал, квадрат с тяжёлой челюстью, груша. */
const HEADS: Record<string, HeadSpec> = {
  "head-round": { d: ellipse(100, 90, 49, 50), earX: 53, earY: 94 },
  "head-oval": { d: ellipse(100, 92, 43, 53), earX: 59, earY: 96 },
  "head-square": {
    d: "M53 72 Q53 40 85 40 H115 Q147 40 147 72 V106 Q147 140 115 140 H85 Q53 140 53 106 Z",
    earX: 54,
    earY: 94,
  },
  "head-pear": {
    d: "M74 44 Q100 34 126 44 Q142 54 146 84 Q154 122 128 138 Q100 147 72 138 Q46 122 54 84 Q58 54 74 44 Z",
    earX: 56,
    earY: 96,
  },
};

export const headSpec = (id: string): HeadSpec => HEADS[id] ?? HEADS["head-round"];

/** Простые полукруги с внутренней линией-завитком в форме «С». */
export function Ears({ head, skin, uid }: { head: string; skin: string; uid: string }): ReactNode {
  const { earX: x, earY: y } = headSpec(head);
  const d = `M${x + 6} ${y - 12} C${x - 14} ${y - 15} ${x - 14} ${y + 15} ${x + 6} ${y + 12} Z`;
  const curl = `M${x - 1} ${y - 5} Q${x - 6.5} ${y} ${x - 1} ${y + 6}`;
  const one = (suffix: string) => (
    <g>
      <Cel id={`${uid}-ear${suffix}`} d={d} fill={skin} dx={-2} dy={-2} />
      <path d={curl} fill="none" stroke={lineColor(skin)} strokeWidth="1.8" strokeLinecap="round" />
    </g>
  );
  return (
    <g>
      {one("l")}
      <g transform="translate(200 0) scale(-1 1)">{one("r")}</g>
    </g>
  );
}

export function HeadShape({ head, skin, uid }: { head: string; skin: string; uid: string }): ReactNode {
  return <Cel id={`${uid}-head`} d={headSpec(head).d} fill={skin} dx={-6} dy={-5} />;
}

function spiral(cx: number, cy: number, radius: number, turns = 2.4, steps = 40): string {
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const r = radius * t;
    points.push(`${i ? "L" : "M"}${(cx + Math.cos(angle) * r).toFixed(1)} ${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return points.join(" ");
}

const EYE_L = { cx: 85.5, cy: 90 };
const EYE_R = { cx: 114.5, cy: 90 };

interface EyesProps {
  id: string;
  skin: string;
  uid: string;
}

/** Форма бровей зависит от выражения глаз: наклон и высота «играют» эмоцию. */
const BROWS: Record<string, [string, string]> = {
  "eyes-dots": ["M72 68 Q85 62 97 66", "M103 66 Q115 62 128 68"],
  "eyes-happy": ["M72 68 Q85 60 97 65", "M103 65 Q115 60 128 68"],
  "eyes-bright": ["M72 65 Q85 57 97 63", "M103 63 Q115 57 128 65"],
  "eyes-wide": ["M71 62 Q85 53 98 59", "M102 59 Q115 53 129 62"],
  "eyes-spiral": ["M72 67 Q85 60 97 64", "M103 66 Q115 62 128 69"],
  "eyes-tired": ["M72 72 L96 69", "M104 69 L128 72"],
};

/** Короткие толстые брови; рисуются поверх волос и могут выходить за контур головы. */
export function Brows({ id, color }: { id: string; color: string }): ReactNode {
  const [left, right] = BROWS[id] ?? BROWS["eyes-dots"];
  return (
    <g fill="none" stroke={color} strokeWidth="5.4" strokeLinecap="round">
      <path d={left} /><path d={right} />
    </g>
  );
}

/** Крупные белки вплотную друг к другу, мелкие зрачки без бликов (блики — только при сильных эмоциях). */
export function Eyes({ id, skin, uid }: EyesProps): ReactNode {
  const eyeLine = mixColors(lineColor(skin), INK, 0.55);

  if (id === "eyes-happy") {
    return (
      <g fill="none" stroke={INK} strokeWidth="3.6" strokeLinecap="round">
        <path d="M72 95 Q85.5 77 99 95" /><path d="M101 95 Q114.5 77 128 95" />
      </g>
    );
  }

  const big = id === "eyes-wide";
  const rx = big ? 15.2 : 14.5;
  const ry = big ? 18 : 16;
  const whites = [EYE_L, EYE_R].map((e) => (
    <ellipse key={e.cx} cx={e.cx} cy={e.cy} rx={rx} ry={ry} fill={WHITE} />
  ));
  const outline = (
    <g fill="none" stroke={eyeLine} strokeWidth={LINE_W}>
      {[EYE_L, EYE_R].map((e) => <ellipse key={e.cx} cx={e.cx} cy={e.cy} rx={rx} ry={ry} />)}
    </g>
  );

  let pupils: ReactNode;
  let lids: ReactNode = null;

  if (id === "eyes-bright") {
    pupils = (
      <g>
        <circle cx="87.5" cy="88.5" r="6.4" fill={INK} /><circle cx="112.5" cy="88.5" r="6.4" fill={INK} />
        <circle cx="85.4" cy="85.8" r="2" fill="#fff" /><circle cx="110.4" cy="85.8" r="2" fill="#fff" />
      </g>
    );
  } else if (id === "eyes-wide") {
    pupils = (
      <g fill={INK}>
        <circle cx="86" cy="90" r="2.4" /><circle cx="114" cy="90" r="2.4" />
      </g>
    );
  } else if (id === "eyes-spiral") {
    pupils = (
      <g fill="none" stroke={INK} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={spiral(EYE_L.cx, EYE_L.cy, 10.5)} /><path d={spiral(EYE_R.cx, EYE_R.cy, 10.5)} />
      </g>
    );
  } else if (id === "eyes-tired") {
    pupils = (
      <g fill={INK}>
        <circle cx="88" cy="94" r="3.4" /><circle cx="112" cy="94" r="3.4" />
      </g>
    );
    const lidY = 87;
    lids = (
      <g>
        {[EYE_L, EYE_R].map((e, i) => (
          <g key={e.cx}>
            <clipPath id={`${uid}-lid${i}`}><ellipse cx={e.cx} cy={e.cy} rx={rx} ry={ry} /></clipPath>
            <g clipPath={`url(#${uid}-lid${i})`}>
              <rect x={e.cx - 16} y={e.cy - 20} width="32" height={lidY - (e.cy - 20)} fill={skin} />
              <path d={`M${e.cx - 16} ${lidY} H${e.cx + 16}`} stroke={eyeLine} strokeWidth="2.4" />
            </g>
          </g>
        ))}
      </g>
    );
  } else {
    pupils = (
      <g fill={INK}>
        <circle cx="88" cy="91" r="3.5" /><circle cx="112" cy="91" r="3.5" />
      </g>
    );
  }

  return (
    <>
      {whites}
      {pupils}
      {lids}
      {outline}
    </>
  );
}

/** Нос — всегда отдельный выразительный элемент: чуть краснее кожи, с румянцем на кончике. */
export function Nose({ id, skin, uid }: { id: string; skin: string; uid: string }): ReactNode {
  const fill = noseColor(skin);
  const flush = "#e0495a";
  switch (id) {
    case "nose-potato":
      return (
        <g>
          <Cel id={`${uid}-nose`} d={ellipse(100, 111, 10.5, 8.6)} fill={fill} dx={-2} dy={-2} />
          <circle cx="100" cy="114" r="4" fill={flush} opacity="0.22" />
        </g>
      );
    case "nose-pointy":
      return <Cel id={`${uid}-nose`} d="M98 99 L111 115 Q101 119 90 114 Q96 111 98 99 Z" fill={fill} dx={-2} dy={-2} />;
    case "nose-hook":
      return <Cel id={`${uid}-nose`} d="M97 98 C91 107 90 116 101 119 C112 119 112 111 105 112 C102 108 103 103 101 98 Z" fill={fill} dx={-2} dy={-2} />;
    default:
      return (
        <g>
          <Cel id={`${uid}-nose`} d={ellipse(100, 110, 6.4, 5)} fill={fill} dx={-1.5} dy={-1.5} />
          <circle cx="100" cy="111.5" r="2.2" fill={flush} opacity="0.3" />
        </g>
      );
  }
}

const MOUTH_RED = "#6e2230";

export function Mouth({ id, skin, braces, uid }: { id: string; skin: string; braces: boolean; uid: string }): ReactNode {
  const line = mixColors(lineColor(skin), "#5a1f24", 0.55);
  const stroke = { fill: "none", stroke: line, strokeWidth: 2.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

  const grin = (withBraces: boolean) => {
    const d = "M83 120 Q100 123 117 120 Q115 144 100 144 Q85 144 83 120 Z";
    return (
      <g>
        <clipPath id={`${uid}-mouth`}><path d={d} /></clipPath>
        <path d={d} fill={MOUTH_RED} />
        <g clipPath={`url(#${uid}-mouth)`}>
          <rect x="80" y="118" width="40" height="10" fill={WHITE} />
          <ellipse cx="100" cy="143" rx="9" ry="5" fill="#e0687a" />
          {withBraces && (
            <g>
              <path d="M84 124.5 H116" stroke="#8d97a2" strokeWidth="1.5" />
              {[88, 95, 102, 109].map((x) => (
                <rect key={x} x={x} y="122.4" width="4.6" height="4.2" rx="1" fill="#d5dce3" stroke="#7a838d" strokeWidth="0.8" />
              ))}
            </g>
          )}
        </g>
        <path d={d} fill="none" stroke={line} strokeWidth="2.4" strokeLinejoin="round" />
      </g>
    );
  };

  if (braces && ["mouth-smile", "mouth-grin", "mouth-smirk"].includes(id)) return grin(true);
  switch (id) {
    case "mouth-grin":
      return grin(false);
    case "mouth-smirk":
      return <path d="M89 128 Q100 133 110 126 Q113 124 115 119" {...stroke} />;
    case "mouth-open": {
      const d = ellipse(100, 130, 8.5, 11);
      return (
        <g>
          <clipPath id={`${uid}-mouth`}><path d={d} /></clipPath>
          <path d={d} fill={MOUTH_RED} />
          <g clipPath={`url(#${uid}-mouth)`}>
            <rect x="90" y="118" width="20" height="5" fill={WHITE} />
            <ellipse cx="100" cy="141" rx="7" ry="5" fill="#e0687a" />
          </g>
          <path d={d} fill="none" stroke={line} strokeWidth="2.4" />
        </g>
      );
    }
    case "mouth-zigzag":
      return <path d="M84 131 L89.5 125 L95 133 L100.5 125 L106 133 L111.5 125 L116 131" {...stroke} strokeWidth="2.6" />;
    default:
      return <path d="M86 124 Q100 137 114 124" {...stroke} />;
  }
}

/** Веснушки и пластырь; брекеты рисует рот. */
export function FaceDetail({ id, skin }: { id: string; skin: string }): ReactNode {
  if (id === "face-freckles") {
    const dot = mixColors(lineColor(skin), "#8a3d1f", 0.35);
    const points: [number, number][] = [[66, 107], [73, 112], [64, 114], [134, 107], [127, 112], [136, 114]];
    return (
      <g fill={dot} opacity="0.85">
        {points.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" />)}
      </g>
    );
  }
  if (id === "face-bandaid") {
    return (
      <g transform="rotate(-24 71 116)">
        <rect x="60" y="112" width="22" height="8.4" rx="3.6" fill="#f4d3a2" stroke={lineColor("#f4d3a2")} strokeWidth="1.8" />
        <rect x="67.5" y="112" width="7" height="8.4" fill="#e6b97f" />
        <g fill={lineColor("#f4d3a2")}>
          <circle cx="64" cy="116.2" r="0.8" /><circle cx="78" cy="116.2" r="0.8" />
        </g>
      </g>
    );
  }
  return null;
}
