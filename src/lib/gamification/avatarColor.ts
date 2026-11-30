/**
 * Цветовая математика для аватаров в стиле «цветной лайн + цел-шейдинг»:
 * контур — это более тёмный насыщенный оттенок заливки, тень — один жёсткий тон темнее.
 * Чистые функции без зависимостей, чтобы их можно было тестировать в Node.
 */

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function hexToHsl(hex: string): Hsl {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const light = clamp01(l);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let rgb: [number, number, number];
  if (hue < 60) rgb = [c, x, 0];
  else if (hue < 120) rgb = [x, c, 0];
  else if (hue < 180) rgb = [0, c, x];
  else if (hue < 240) rgb = [0, x, c];
  else if (hue < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return `#${rgb.map((value) => Math.round((value + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Смешивает два цвета: `t = 0` — первый, `t = 1` — второй. */
export function mixColors(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const clean = hex.replace("#", "");
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * clamp01(t));
  return `#${[mix(ar, br), mix(ag, bg), mix(ab, bb)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Цветной контур: тёмнее и насыщеннее заливки. Нейтральные (белые, серые) заливки получают
 * тёплый коричневатый контур, как в мультфильмах с рисованными линиями.
 */
export function lineColor(fill: string): string {
  const { h, s, l } = hexToHsl(fill);
  if (s < 0.12) return hslToHex({ h: 28, s: 0.28, l: Math.max(0.12, l * 0.5) });
  return hslToHex({ h, s: Math.min(0.85, s * 0.95 + 0.04), l: Math.max(0.1, l * 0.4) });
}

/** Цел-тень: один жёсткий тон темнее, чуть холоднее и насыщеннее. */
export function shadeColor(fill: string): { shade: string; lit: string } {
  const { h, s, l } = hexToHsl(fill);
  const neutral = s < 0.12;
  const shade = hslToHex({ h: neutral ? 250 : h - 6, s: neutral ? 0.12 : s * 1.05 + 0.04, l: l * (neutral ? 0.84 : 0.8) });
  return { shade, lit: fill };
}

/** Чуть светлее (для бликов на одежде и стеклах). */
export function lightenColor(fill: string, amount = 0.12): string {
  const { h, s, l } = hexToHsl(fill);
  return hslToHex({ h, s, l: l + (1 - l) * amount });
}

/** Нос и румянец: оттенок кожи, смещённый к розово-красному. */
export function noseColor(skin: string): string {
  return mixColors(skin, "#e0615a", 0.38);
}
