export function previewPoints(points: number[]) {
  const count = Math.floor(points.length / 3), result: number[] = [];
  const size = Math.min(count, 240);
  for (let i = 0; i < size; i++) {
    const offset = (size === 1 ? 0 : Math.round(i * (count - 1) / (size - 1))) * 3;
    result.push(Math.round(points[offset] * 10) / 10, Math.round(points[offset + 1] * 10) / 10, Math.round(points[offset + 2] * 100) / 100);
  }
  return result;
}
export function readPreviewPoints(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 720 || raw.length % 3) return null;
  if (!raw.every((value, i) => typeof value === "number" && Number.isFinite(value) && (i % 3 === 2 ? value >= 0 && value <= 1 : Math.abs(value) < 1e7))) return null;
  return raw;
}

