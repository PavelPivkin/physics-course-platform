import katex, { type KatexOptions } from "katex";

const COMMON_KATEX_OPTIONS: KatexOptions = {
  output: "htmlAndMathml",
  trust: false,
  strict: (errorCode) => errorCode === "unicodeTextInMathMode" ? "ignore" : "warn",
};

const withCommonOptions = (options: KatexOptions = {}): KatexOptions => ({
  ...COMMON_KATEX_OPTIONS,
  ...options,
});

/** Серверный и React-рендер формул используют ту же версию и настройки KaTeX, что и доска. */
export function renderLatexToString(source: string, options: KatexOptions = {}) {
  return katex.renderToString(source, withCommonOptions(options));
}

/** Рендер формулы в существующий DOM-элемент — для интерактивной доски. */
export function renderLatexInto(element: HTMLElement, source: string, options: KatexOptions = {}) {
  katex.render(source, element, withCommonOptions(options));
}
