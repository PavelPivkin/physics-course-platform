export const MAX_FORMULA_SOURCE_LENGTH = 400;

export function normalizeFormulaSource(value: unknown) {
  if (typeof value !== "string") return "\\square";
  const source = value.trim().slice(0, MAX_FORMULA_SOURCE_LENGTH);
  return source || "\\square";
}

export function estimateFormulaSize(value: unknown) {
  const source = normalizeFormulaSource(value);
  const visible = source
    .replace(/\\(?:frac|dfrac|tfrac)\b/g, "__")
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\b/g, "")
    .replace(/\\[a-zA-Z]+/g, "x")
    .replace(/[{}_^]/g, "")
    .replace(/\\./g, "x");
  const fractions = (source.match(/\\(?:frac|dfrac|tfrac)\b/g) || []).length;
  const largeOperators = (source.match(/\\(?:sum|prod|int|lim)\b/g) || []).length;
  return {
    width: clamp(54 + visible.length * 20 + fractions * 20, 96, 760),
    height: clamp(58 + fractions * 20 + largeOperators * 18, 58, 150),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
