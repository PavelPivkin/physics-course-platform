import type { ReactNode } from "react";
import { lightenColor, lineColor } from "../../../lib/gamification/avatarColor.ts";
import { Cel, INK, lineProps } from "./shapes.tsx";

const SHOULDERS = "M10 200 C12 167 54 152 100 152 C146 152 188 167 190 200 Z";
const CREAM = "#fff1d0";

/** Мешковатая одежда: простой силуэт, 1–2 складки, один крупный читаемый узор. */
export function Outfit({ id, skin, uid }: { id: string; skin: string; uid: string }): ReactNode {
  const base = (fill: string, key = "o") => <Cel id={`${uid}-${key}`} d={SHOULDERS} fill={fill} dx={-7} dy={-5} />;
  const fold = (fill: string) => (
    <g {...lineProps(fill, 2)}>
      <path d="M28 192 Q38 178 52 173" /><path d="M172 192 Q162 178 148 173" />
    </g>
  );
  const neck = (d = "M82 152 Q100 172 118 152 Z") => (
    <path d={d} fill={skin} stroke={lineColor(skin)} strokeWidth="2.2" strokeLinejoin="round" />
  );

  switch (id) {
    case "outfit-sweater": {
      const color = "#7a57b8";
      return (
        <>
          {base(color)}
          {fold(color)}
          <Cel id={`${uid}-collar`} d="M74 152 Q100 172 126 152 L128 161 Q100 182 72 161 Z" fill={lightenColor(color, 0.16)} dx={-2} dy={-2} />
          <path d="M106 170 L89 190 L100 190 L93 201 L115 180 L103 180 Z" fill="#ffd23f" stroke={lineColor("#ffd23f")} strokeWidth="2" strokeLinejoin="round" />
        </>
      );
    }
    case "outfit-flannel": {
      const color = "#b5432e";
      return (
        <>
          {base(color)}
          <defs>
            <pattern id={`${uid}-plaid`} width="24" height="24" patternUnits="userSpaceOnUse">
              <rect width="24" height="24" fill="none" />
              <rect x="0" width="7" height="24" fill="#2a1713" opacity="0.38" />
              <rect y="0" width="24" height="7" fill="#2a1713" opacity="0.38" />
              <rect x="14" width="2" height="24" fill="#f0c36d" opacity="0.7" />
              <rect y="14" width="24" height="2" fill="#f0c36d" opacity="0.7" />
            </pattern>
          </defs>
          <path d={SHOULDERS} fill={`url(#${uid}-plaid)`} />
          <path d="M88 152 L100 172 L112 152 Z" fill="#f3e9d2" stroke={lineColor("#f3e9d2")} strokeWidth="2" strokeLinejoin="round" />
          <g fill={color} stroke={lineColor(color)} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M78 151 L98 180 L100 152 Z" /><path d="M122 151 L102 180 L100 152 Z" />
          </g>
          <path d="M100 180 V201" stroke={lineColor(color)} strokeWidth="2" />
          <g fill="#f3e9d2" stroke={lineColor(color)} strokeWidth="1.2"><circle cx="100" cy="188" r="2.2" /><circle cx="100" cy="197" r="2.2" /></g>
          {fold(color)}
        </>
      );
    }
    case "outfit-vest": {
      const shirt = "#e08a3c";
      const vest = "#2d5b94";
      return (
        <>
          {base(shirt)}
          {fold(shirt)}
          {neck()}
          <Cel id={`${uid}-vl`} d="M30 200 C32 174 62 156 87 152 L99 201 Z" fill={vest} dx={-4} dy={-3} />
          <Cel id={`${uid}-vr`} d="M170 200 C168 174 138 156 113 152 L101 201 Z" fill={vest} dx={-4} dy={-3} />
          <g fill="#f3e9d2" stroke={lineColor(vest)} strokeWidth="1.2"><circle cx="94" cy="186" r="2.4" /><circle cx="94" cy="196" r="2.4" /></g>
        </>
      );
    }
    case "outfit-labcoat": {
      const shirt = "#4d7fb8";
      const coat = "#f1ecdd";
      return (
        <>
          {base(shirt)}
          {neck()}
          <Cel id={`${uid}-cl`} d="M10 200 C12 168 52 153 84 152 L98 201 Z" fill={coat} dx={-5} dy={-4} />
          <Cel id={`${uid}-cr`} d="M190 200 C188 168 148 153 116 152 L102 201 Z" fill={coat} dx={-5} dy={-4} />
          <g fill={lightenColor(coat, 0.4)} stroke={lineColor(coat)} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M84 152 L72 172 L92 172 Z" /><path d="M116 152 L128 172 L108 172 Z" />
          </g>
          <rect x="128" y="178" width="22" height="20" rx="2" fill="none" stroke={lineColor(coat)} strokeWidth="2" />
          <path d="M136 172 V182 M142 174 V182" stroke="#d7493a" strokeWidth="3" strokeLinecap="round" />
          {fold(coat)}
        </>
      );
    }
    case "outfit-suit": {
      const jacket = "#4a4a5c";
      return (
        <>
          {base(jacket)}
          <path d="M84 152 L100 190 L116 152 Z" fill="#f6f2e8" stroke={lineColor("#f6f2e8")} strokeWidth="2" strokeLinejoin="round" />
          <g fill={lightenColor(jacket, 0.14)} stroke={lineColor(jacket)} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M80 151 L66 186 L98 192 L88 160 Z" /><path d="M120 151 L134 186 L102 192 L112 160 Z" />
          </g>
          <path d="M95 158 H105 L103.5 167 H96.5 Z M96.5 167 L93.5 192 L100 199 L106.5 192 L103.5 167 Z" fill="#c0392b" stroke={lineColor("#c0392b")} strokeWidth="1.8" strokeLinejoin="round" />
          {fold(jacket)}
        </>
      );
    }
    case "outfit-formula": {
      const color = "#2f6f6a";
      return (
        <>
          {base(color)}
          {fold(color)}
          {neck()}
          <text x="100" y="188" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fontSize="17" fill={CREAM}>E = mc²</text>
        </>
      );
    }
    case "outfit-explorer": {
      const color = "#6b7a3a";
      const lining = "#e0762c";
      return (
        <>
          {base(color)}
          <path d="M80 152 L100 180 L120 152 Z" fill={lining} stroke={lineColor(lining)} strokeWidth="2" strokeLinejoin="round" />
          <g fill={color} stroke={lineColor(color)} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M82 150 L66 166 L94 178 L100 162 Z" /><path d="M118 150 L134 166 L106 178 L100 162 Z" />
          </g>
          <path d="M100 180 V201" stroke={lineColor(color)} strokeWidth="2.2" />
          <g fill="none" stroke={lineColor(color)} strokeWidth="2" strokeLinejoin="round">
            <rect x="48" y="180" width="26" height="18" rx="3" /><rect x="126" y="180" width="26" height="18" rx="3" />
          </g>
          {fold(color)}
        </>
      );
    }
    case "outfit-docent": {
      // Мантия доцента: глубокий фиолетовый, золотой кант и белый воротник.
      const color = "#4b2a7a";
      const gold = "#e8b84a";
      return (
        <>
          {base(color)}
          <path d="M72 152 L100 200 L128 152 Z" fill="#f4f1e6" stroke={lineColor("#f4f1e6")} strokeWidth="2" strokeLinejoin="round" />
          <g fill={lightenColor(color, 0.1)} stroke={lineColor(color)} strokeWidth="2.2" strokeLinejoin="round">
            <path d="M80 151 L58 200 H92 L104 160 Z" /><path d="M120 151 L142 200 H108 L96 160 Z" />
          </g>
          <g fill="none" stroke={gold} strokeWidth="3" strokeLinecap="round">
            <path d="M80 152 L60 198" /><path d="M120 152 L140 198" />
            <path d="M24 194 Q30 184 40 180" /><path d="M176 194 Q170 184 160 180" />
          </g>
          {neck("M86 152 Q100 168 114 152 Z")}
          <g transform="translate(100 182)">
            <circle r="8.4" fill={gold} stroke={lineColor(gold)} strokeWidth="1.8" />
            <text y="4.6" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fontSize="12" fill="#5a3a08">Σ</text>
          </g>
        </>
      );
    }
    default: {
      // Футболка с атомом.
      const color = "#e2873b";
      return (
        <>
          {base(color)}
          {fold(color)}
          {neck()}
          <g transform="translate(100 186)">
            <g fill="none" stroke={CREAM} strokeWidth="2.2">
              <ellipse rx="14" ry="5.6" /><ellipse rx="14" ry="5.6" transform="rotate(60)" /><ellipse rx="14" ry="5.6" transform="rotate(120)" />
            </g>
            <circle r="3.4" fill="#fff" stroke={lineColor(color)} strokeWidth="1.4" />
          </g>
        </>
      );
    }
  }
}

/** Очки в толстой оправе: крупные, чтобы читались даже на 44 px. */
export function Eyewear({ id }: { id: string }): ReactNode {
  const frame = "#6a3b1f";
  switch (id) {
    case "eyewear-round":
      return (
        <g>
          <g fill="#ffffff" fillOpacity="0.16" stroke={frame} strokeWidth="4">
            <circle cx="84" cy="90" r="17.5" /><circle cx="116" cy="90" r="17.5" />
          </g>
          <path d="M100 89 Q100 86 100 89" stroke={frame} strokeWidth="4" strokeLinecap="round" />
          <path d="M67 86 L54 83 M133 86 L146 83" stroke={frame} strokeWidth="3.4" strokeLinecap="round" />
          <path d="M72 80 Q76 76 82 75" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" />
        </g>
      );
    case "eyewear-square":
      return (
        <g>
          <g fill="#ffffff" fillOpacity="0.14" stroke="#b5432e" strokeWidth="4" strokeLinejoin="round">
            <rect x="64" y="73" width="34" height="32" rx="8" /><rect x="102" y="73" width="34" height="32" rx="8" />
          </g>
          <path d="M98 85 H102" stroke="#b5432e" strokeWidth="4" strokeLinecap="round" />
          <path d="M64 82 L53 80 M136 82 L147 80" stroke="#b5432e" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      );
    case "eyewear-goggles":
      return (
        <g>
          <path d="M50 90 H150" stroke="#8a5a2c" strokeWidth="9" strokeLinecap="round" />
          <path d="M50 90 H150" stroke="#c18a4a" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" />
          <g fill="#7fd3c8" fillOpacity="0.4" stroke="#c6a24a" strokeWidth="5">
            <circle cx="84" cy="90" r="17" /><circle cx="116" cy="90" r="17" />
          </g>
          <g fill="none" stroke="#7a5a1c" strokeWidth="1.2"><circle cx="84" cy="90" r="19.6" /><circle cx="116" cy="90" r="19.6" /></g>
          <path d="M74 82 Q78 77 85 76 M106 82 Q110 77 117 76" fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    case "eyewear-shades":
      return (
        <g>
          <g fill="#2a2430" stroke="#161219" strokeWidth="3.4" strokeLinejoin="round">
            <path d="M62 76 H98 V92 Q98 108 82 108 Q64 108 62 92 Z" />
            <path d="M102 76 H138 V92 Q136 108 118 108 Q102 108 102 92 Z" />
          </g>
          <path d="M98 80 H102" stroke="#161219" strokeWidth="4" />
          <path d="M62 80 L52 78 M138 80 L148 78" stroke="#161219" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M68 82 L76 82 M108 82 L116 82" stroke="#fff" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    default:
      return null;
  }
}

/** Головные уборы: плотно сидят и сильно меняют силуэт. Нижняя кромка выше бровей. */
export function Headwear({ id, uid, animated = false }: { id: string; uid: string; animated?: boolean }): ReactNode {
  switch (id) {
    case "hat-cap": {
      const blue = "#2f6cae";
      return (
        <g>
          <Cel id={`${uid}-hat`} d="M50 62 C47 18 153 18 150 62 C128 55 72 55 50 62 Z" fill={blue} dx={-6} dy={-4} />
          <path d="M100 30 V57" stroke={lineColor(blue)} strokeWidth="1.8" />
          <circle cx="100" cy="30" r="3.4" fill={lightenColor(blue, 0.2)} stroke={lineColor(blue)} strokeWidth="1.6" />
          {/* Эмблема-сосна */}
          <g fill="#f4f1e6" stroke={lineColor(blue)} strokeWidth="1.2" strokeLinejoin="round">
            <path d="M100 36 L93 46 H107 Z" /><path d="M100 42 L91 52 H109 Z" />
          </g>
          <Cel id={`${uid}-brim`} d="M54 60 C72 53 128 53 146 60 C150 66 138 70 100 70 C62 70 50 66 54 60 Z" fill="#245a96" dx={-3} dy={-2} />
        </g>
      );
    }
    case "hat-ushanka": {
      const fur = "#a99c8a";
      const light = "#d8cfbf";
      return (
        <g>
          <Cel id={`${uid}-hat`} d="M50 66 C46 20 154 20 150 66 Z" fill={fur} dx={-6} dy={-4} />
          <Cel id={`${uid}-band`} d="M48 68 C48 50 152 50 152 68 L152 58 C152 44 48 44 48 58 Z" fill={light} dx={-3} dy={-2} />
          <Cel id={`${uid}-fl`} d="M48 62 C36 70 34 102 42 116 C54 122 64 112 62 98 L60 66 Z" fill={fur} dx={-3} dy={-3} />
          <g transform="translate(200 0) scale(-1 1)">
            <Cel id={`${uid}-fr`} d="M48 62 C36 70 34 102 42 116 C54 122 64 112 62 98 L60 66 Z" fill={fur} dx={-3} dy={-3} />
          </g>
          <path d="M40 112 C44 118 54 118 60 108" fill="none" stroke={light} strokeWidth="5" strokeLinecap="round" />
          <g transform="translate(200 0) scale(-1 1)"><path d="M40 112 C44 118 54 118 60 108" fill="none" stroke={light} strokeWidth="5" strokeLinecap="round" /></g>
        </g>
      );
    }
    case "hat-fez": {
      const red = "#b8322a";
      return (
        <g>
          <Cel id={`${uid}-hat`} d="M62 64 L70 24 Q100 18 130 24 L138 64 Q100 70 62 64 Z" fill={red} dx={-5} dy={-3} />
          <path d="M64 56 Q100 62 136 56" fill="none" stroke={lineColor(red)} strokeWidth="1.8" />
          <path d="M128 25 Q152 30 150 52" fill="none" stroke="#e8b84a" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M146 50 H154 L155 66 H145 Z" fill="#e8b84a" stroke={lineColor("#e8b84a")} strokeWidth="1.6" strokeLinejoin="round" />
        </g>
      );
    }
    case "hat-headband": {
      const color = "#d4547e";
      return (
        <g>
          <path d="M51 74 C54 36 146 36 149 74" fill="none" stroke={lineColor(color)} strokeWidth="11" strokeLinecap="round" />
          <path d="M51 74 C54 36 146 36 149 74" fill="none" stroke={color} strokeWidth="6.6" strokeLinecap="round" />
          <g transform="translate(128 46)">
            {[0, 72, 144, 216, 288].map((angle) => (
              <circle key={angle} cx="0" cy="-6.4" r="5.2" fill="#ffd23f" stroke={lineColor("#ffd23f")} strokeWidth="1.4" transform={`rotate(${angle})`} />
            ))}
            <circle r="3.8" fill="#e0762c" stroke={INK} strokeOpacity="0.4" strokeWidth="1" />
          </g>
        </g>
      );
    }
    case "hat-halo": {
      // Нимб из силовых линий: светящееся кольцо и дуги магнитного поля над головой.
      return (
        <g>
          <g fill="none" strokeLinecap="round">
            <path d="M58 30 C70 -2 130 -2 142 30" stroke="#9fd0ff" strokeWidth="1.8" opacity="0.8" strokeDasharray="4 5">
              {animated && <animate attributeName="stroke-dashoffset" from="0" to="-18" dur="1.4s" repeatCount="indefinite" />}
            </path>
            <path d="M46 34 C58 -14 142 -14 154 34" stroke="#639bf2" strokeWidth="1.6" opacity="0.6" strokeDasharray="4 6">
              {animated && <animate attributeName="stroke-dashoffset" from="0" to="-20" dur="2s" repeatCount="indefinite" />}
            </path>
          </g>
          <ellipse cx="100" cy="24" rx="40" ry="10" fill="none" stroke="#7a5210" strokeWidth="8" opacity="0.6" />
          <ellipse cx="100" cy="24" rx="40" ry="10" fill="none" stroke="#ffd96a" strokeWidth="5" strokeLinecap="round">
            {animated && <animate attributeName="stroke" values="#ffd96a;#fff6c8;#ffd96a" dur="2.2s" repeatCount="indefinite" />}
          </ellipse>
          <ellipse cx="100" cy="24" rx="40" ry="10" fill="none" stroke="#fffbe0" strokeWidth="1.4" opacity="0.9" />
        </g>
      );
    }
    default:
      return null;
  }
}
