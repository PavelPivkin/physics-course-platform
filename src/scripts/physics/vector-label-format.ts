const subscriptCharacters: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "ₐ": "A" };

const escapeText = (value: string) => value.replace(/[{}\\]/g, "").slice(0, 24);
const normalizeSubscripts = (value: string) => [...value].map((character) => subscriptCharacters[character] || character).join("");

export function vectorSymbolLatex(label: string) {
  const normalized = normalizeSubscripts(label.trim() || "F");
  if (normalized === "ΣF") return "\\sum\\vec{F}";
  const force = normalized.match(/^F(.+)$/u);
  if (force) return `\\vec{F}_{\\mathrm{${escapeText(force[1])}}}`;
  if (/^[A-Za-zА-Яа-я]$/u.test(normalized)) return `\\vec{${normalized}}`;
  return `\\vec{\\mathrm{${escapeText(normalized)}}}`;
}

export function vectorValueLatex(label: string, magnitude: number | undefined, unit = "Н", suffix = "") {
  const symbol = vectorSymbolLatex(label);
  if (!Number.isFinite(magnitude)) return symbol;
  let displayedMagnitude = magnitude as number;
  let displayedUnit = unit;
  if (unit === "Н" && Math.abs(displayedMagnitude) >= 1_000_000) { displayedMagnitude /= 1_000_000; displayedUnit = "МН"; }
  else if (unit === "Н" && Math.abs(displayedMagnitude) >= 1_000) { displayedMagnitude /= 1_000; displayedUnit = "кН"; }
  const value = formatNumber(displayedMagnitude).replace(".", "{,}");
  const normalizedUnit = escapeText(displayedUnit);
  const normalizedSuffix = escapeText(suffix);
  return `${symbol}\\; ${value}\\,\\mathrm{${normalizedUnit}}${normalizedSuffix ? `\\;(\\mathrm{${normalizedSuffix}})` : ""}`;
}

export function formatNumber(value: number) {
  const absolute = Math.abs(value);
  if (absolute >= 100) return value.toFixed(0);
  if (absolute >= 10) return value.toFixed(1);
  return value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
