// Модель рукописного ввода. Только сериализуемые данные: без DOM, Konva и функций.
// Штрихи хранятся в мировых координатах доски (1 единица = 1 пиксель при масштабе 100%).


/** Штрих: плоский массив [x, y, давление, x, y, давление, ...]. Координаты — мировые, как у остальных объектов доски. */
export type InkStroke = {
  id: string;
  pts: number[];
  /** Цвет штриха из `INK_COLORS`. Нет поля — цвет темы (белый на тёмной доске, тёмно-синий на светлой). */
  color?: string;
};

/** Цвета карандаша (палитра STYLE_GUIDE.md и несколько дополнительных). `null` — цвет темы. */
export const INK_COLORS = [
  { value: null, label: "Цвет темы" },
  { value: "#ff401c", label: "Оранжевый" },
  { value: "#639bf2", label: "Светло-синий" },
  { value: "#4cc38a", label: "Зелёный" },
  { value: "#f5c542", label: "Жёлтый" },
  { value: "#b388f0", label: "Фиолетовый" },
] as const;

/** Допустимый цвет штриха или `undefined`: из сети и файлов принимаем только цвета палитры. */
export function normalizeInkColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const color = value.trim().toLowerCase();
  return INK_COLORS.some((item) => item.value === color) ? color : undefined;
}


export const INK_LIMITS = {
  /** Штрихов на доске. */
  strokes: 6000,
  pointsPerStroke: 2400,
  idLength: 40,
} as const;

const finite = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function normalizeInkStroke(value: unknown, fallbackId: string): InkStroke | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  if (!Array.isArray(source.pts)) return null;
  const count = Math.min(Math.floor(source.pts.length / 3), INK_LIMITS.pointsPerStroke);
  if (count < 1) return null;
  const pts: number[] = [];
  for (let index = 0; index < count; index++) {
    pts.push(
      round(finite(source.pts[index * 3]), 1),
      round(finite(source.pts[index * 3 + 1]), 1),
      round(Math.min(1, Math.max(0, finite(source.pts[index * 3 + 2], .5))), 2),
    );
  }
  const id = typeof source.id === "string" && source.id ? source.id.slice(0, INK_LIMITS.idLength) : fallbackId;
  const color = normalizeInkColor(source.color);
  return color ? { id, pts, color } : { id, pts };
}

/** Нормализует список штрихов с границы ввода (хранилище, сеть): отбрасывает мусор и дубли идентификаторов. */
export function normalizeInkStrokes(value: unknown, limit: number = INK_LIMITS.strokes): InkStroke[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const strokes: InkStroke[] = [];
  for (const [index, raw] of value.entries()) {
    if (strokes.length >= limit) break;
    const stroke = normalizeInkStroke(raw, `stroke-${index + 1}`);
    if (!stroke || ids.has(stroke.id)) continue;
    ids.add(stroke.id);
    strokes.push(stroke);
  }
  return strokes;
}

export type InkBounds = { left: number; top: number; right: number; bottom: number };

export function strokeBounds(stroke: InkStroke): InkBounds {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let index = 0; index < stroke.pts.length; index += 3) {
    const x = stroke.pts[index], y = stroke.pts[index + 1];
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return { left, top, right, bottom };
}

export function inkBounds(strokes: InkStroke[]): InkBounds | null {
  if (!strokes.length) return null;
  const all = strokes.map(strokeBounds);
  return {
    left: Math.min(...all.map((b) => b.left)),
    top: Math.min(...all.map((b) => b.top)),
    right: Math.max(...all.map((b) => b.right)),
    bottom: Math.max(...all.map((b) => b.bottom)),
  };
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Ластик по штриху: возвращает идентификаторы штрихов, задетых кругом радиуса `radius`. */
export function strokesTouchedByCircle(strokes: InkStroke[], x: number, y: number, radius: number): string[] {
  const touched: string[] = [];
  for (const stroke of strokes) {
    const bounds = strokeBounds(stroke);
    if (x < bounds.left - radius || x > bounds.right + radius || y < bounds.top - radius || y > bounds.bottom + radius) continue;
    const pts = stroke.pts;
    let hit = pts.length === 3 && Math.hypot(pts[0] - x, pts[1] - y) <= radius;
    for (let index = 0; !hit && index + 5 < pts.length; index += 3) {
      hit = distanceToSegment(x, y, pts[index], pts[index + 1], pts[index + 3], pts[index + 4]) <= radius;
    }
    if (hit) touched.push(stroke.id);
  }
  return touched;
}

/** Преобразует точки штриха живого пера в формат хранения. */
export function strokeFromPoints(id: string, points: Array<{ x: number; y: number; p: number }>, color?: string): InkStroke {
  const step = points.length > INK_LIMITS.pointsPerStroke ? Math.ceil(points.length / INK_LIMITS.pointsPerStroke) : 1;
  const pts: number[] = [];
  for (let index = 0; index < points.length; index += step) {
    const point = points[index];
    pts.push(round(point.x, 1), round(point.y, 1), round(point.p, 2));
  }
  const last = points.at(-1);
  if (last && step > 1) pts.push(round(last.x, 1), round(last.y, 1), round(last.p, 2));
  return color ? { id, pts, color } : { id, pts };
}
