// Вставка фрагмента LaTeX в текстовое поле: чистая функция, общая для окна формулы и панели рукописи.

export type SnippetResult = { value: string; selectionStart: number; selectionEnd: number };

/**
 * Вставляет `snippet` на место выделения. Если в нём есть `placeholder`, он остаётся выделенным,
 * чтобы его можно было сразу заменить. Пробелы добавляются только там, где соседний символ не пробел.
 */
export function applySnippet(value: string, start: number, end: number, snippet: string, placeholder: string, maxLength: number): SnippetResult {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const prefix = value.slice(0, from);
  const suffix = value.slice(to);
  const spacerBefore = prefix && !/\s$/.test(prefix) ? " " : "";
  const spacerAfter = suffix && !/^\s/.test(suffix) ? " " : "";
  const next = `${prefix}${spacerBefore}${snippet}${spacerAfter}${suffix}`.slice(0, maxLength);
  const placeholderOffset = placeholder ? snippet.indexOf(placeholder) : -1;
  const selectionStart = Math.min(next.length, from + spacerBefore.length + (placeholderOffset >= 0 ? placeholderOffset : snippet.length));
  const selectionEnd = Math.min(next.length, placeholderOffset >= 0 ? selectionStart + placeholder.length : selectionStart);
  return { value: next, selectionStart, selectionEnd };
}
