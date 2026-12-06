/**
 * Валюты и показатели игрока: иконки, слова и склонение в одном месте.
 * Иконки описаны данными, поэтому их рисуют и React-компоненты (`Currency.tsx`),
 * и DOM-код вне React (всплывающие награды в `bridge.ts`).
 */

export type CurrencyKind = "lumens" | "impulse" | "streak";

export interface IconPart {
  tag: "path" | "circle";
  attrs: Record<string, string | number>;
}

export const CURRENCY_ICONS: Record<CurrencyKind, IconPart[]> = {
  streak: [{ tag: "path", attrs: { d: "M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.2 1.4.8 2.2 1.6 2.6C10.2 7.6 10.6 4.6 12 2Z" } }],
  impulse: [{ tag: "path", attrs: { d: "M13 2 4 14h6l-1 8 9-12h-6l1-8Z" } }],
  lumens: [
    { tag: "circle", attrs: { cx: 12, cy: 12, r: 4 } },
    { tag: "path", attrs: { d: "M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" } },
  ],
};

export const CURRENCY_NAMES: Record<CurrencyKind, string> = {
  lumens: "Люмены",
  impulse: "Импульс",
  streak: "Серия",
};

const WORDS: Record<CurrencyKind, [string, string, string]> = {
  lumens: ["люмен", "люмена", "люменов"],
  impulse: ["импульс", "импульса", "импульсов"],
  streak: ["день", "дня", "дней"],
};

/** Склонение по числу: 1 день, 2 дня, 5 дней. */
export function pluralRu(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(count)) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

/** Пустое или нечисловое значение считаем нулём, чтобы в интерфейсе не появлялось «не число». */
export function currencyAmount(amount: number | null | undefined): number {
  const value = Number(amount);
  return Number.isFinite(value) ? value : 0;
}

/** Текст для скринридеров и подсказок: «30 люменов», «+10 импульса». */
export function currencyText(kind: CurrencyKind, amount: number | null | undefined, sign = false): string {
  const value = currencyAmount(amount);
  const [one, few, many] = WORDS[kind];
  return `${sign && value > 0 ? "+" : ""}${value} ${pluralRu(value, one, few, many)}`;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Та же иконка, что рисует React, но обычным DOM (для всплывающих наград). */
export function createCurrencyIconElement(kind: CurrencyKind): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `currency-icon is-${kind}`);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const part of CURRENCY_ICONS[kind]) {
    const node = document.createElementNS(SVG_NS, part.tag);
    for (const [name, value] of Object.entries(part.attrs)) node.setAttribute(name, String(value));
    svg.append(node);
  }
  return svg;
}
