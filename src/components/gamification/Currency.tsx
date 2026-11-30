import { createElement } from "react";
import { CURRENCY_ICONS, currencyText, type CurrencyKind } from "../../lib/gamification/currency.ts";

const number = new Intl.NumberFormat("ru-RU");

/** Иконка валюты или показателя. Цвет задаёт класс `is-<вид>` (как в шапке). */
export function CurrencyIcon({ kind, className = "" }: { kind: CurrencyKind; className?: string }) {
  return (
    <svg className={`currency-icon is-${kind} ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true">
      {CURRENCY_ICONS[kind].map((part, index) => createElement(part.tag, { key: index, ...part.attrs }))}
    </svg>
  );
}

/**
 * Количество с иконкой вместо слов «люмен» и «лм»: `<Currency kind="lumens" amount={30} />`.
 * Для скринридера и подсказки полный текст («30 люменов»).
 */
export function Currency({ kind, amount, sign = false }: { kind: CurrencyKind; amount: number; sign?: boolean }) {
  const text = currencyText(kind, amount, sign);
  return (
    <span className={`currency is-${kind}`} title={text}>
      <CurrencyIcon kind={kind} />
      <b aria-hidden="true">{sign && amount > 0 ? "+" : ""}{number.format(amount)}</b>
      <span className="sr-only">{text}</span>
    </span>
  );
}
