const SUBSCRIPT_DIGITS: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

export function nextIndexedForceLabel(labels: Array<string | undefined>) {
  const indexes = labels.flatMap((label) => {
    const normalized = [...(label || "")].map((character) => SUBSCRIPT_DIGITS[character] || character).join("").replace(/[_{\s}]/g, "");
    const match = normalized.match(/^F(\d+)$/u);
    return match ? [Number(match[1])] : [];
  });
  return `F${Math.max(0, ...indexes) + 1}`;
}
