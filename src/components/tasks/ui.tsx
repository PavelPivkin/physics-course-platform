import { useEffect, useMemo, useState, type ReactNode } from "react";
import { renderLatexToString } from "../../lib/latex.ts";
import { parsePromptSegments } from "../../scripts/physics/task-solution-text.ts";
import { IconX } from "./icons.tsx";

/**
 * Поле формы по схеме DaisyUI 5: `fieldset` + `fieldset-legend`.
 * `as="div"` — когда внутри несколько контролов (join, список), чтобы клик по подписи не фокусировал случайный из них.
 */
export function Field({
  label,
  hint,
  error,
  className = "",
  as = "label",
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
  as?: "label" | "div";
  children: ReactNode;
}) {
  const Tag = as;
  return (
    <Tag className={`fieldset min-w-0 ${className}`}>
      <span className="fieldset-legend">{label}</span>
      {children}
      {error ? <span className="label text-error whitespace-normal">{error}</span> : hint ? <span className="label whitespace-normal">{hint}</span> : null}
    </Tag>
  );
}

/** Каркас окна: заголовок с кнопкой закрытия, прокручиваемое тело и закреплённый низ с действиями. */
export function ModalShell({
  eyebrow,
  title,
  onClose,
  tabs,
  banner,
  footer,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  onClose: () => void;
  tabs?: ReactNode;
  banner?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start gap-3 border-b border-base-content/15 px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0 grow">
          {eyebrow && <p className="mb-1 text-xs uppercase tracking-[0.18em] text-secondary">{eyebrow}</p>}
          <h2 className="line-clamp-3 text-lg uppercase leading-snug tracking-wide sm:text-xl">{title}</h2>
        </div>
        <button className="btn btn-outline btn-square btn-sm shrink-0" type="button" aria-label="Закрыть" onClick={onClose}>
          <IconX className="size-5" />
        </button>
      </header>
      {tabs && <div className="border-b border-base-content/15 px-2 sm:px-4">{tabs}</div>}
      {banner && <div className="px-4 pt-3 sm:px-6">{banner}</div>}
      <div className="min-h-0 grow overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
      {footer && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-base-content/15 bg-base-200 px-4 py-3 sm:px-6">
          {footer}
        </footer>
      )}
    </div>
  );
}

/** Закрывает открытый DaisyUI-dropdown (он держится на фокусе). */
export function closeDropdown() {
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
}

const PLURAL = new Intl.PluralRules("ru");

export function pluralRu(count: number, forms: [one: string, few: string, many: string]): string {
  const rule = PLURAL.select(count);
  return rule === "one" ? forms[0] : rule === "few" ? forms[1] : forms[2];
}

export function splitList(text: string): string[] {
  return text.split(",").map((part) => part.trim()).filter(Boolean);
}

/** Список через запятую: пока пользователь печатает «а, », запятая не должна исчезать. */
export function ListField({ label, hint, value, onValue, className }: { label: string; hint?: string; value: string[]; onValue: (value: string[]) => void; className?: string }) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => {
    if (splitList(text).join("\u0000") !== value.join("\u0000")) setText(value.join(", "));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps -- синхронизация только при внешней смене списка
  return (
    <Field label={label} hint={hint} className={className}>
      <input className="input w-full" value={text} onChange={(event) => { setText(event.target.value); onValue(splitList(event.target.value)); }} />
    </Field>
  );
}

/** Формула KaTeX. Битый LaTeX не роняет интерфейс: KaTeX рисует его красным. */
export function Latex({ source, className = "" }: { source: string; className?: string }) {
  const html = useMemo(() => {
    try { return renderLatexToString(source, { throwOnError: false, displayMode: false }); }
    catch { return ""; }
  }, [source]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Содержимое блока: формула целиком или текст с формулами `$…$`. */
export function BlockContent({ kind, content }: { kind: "text" | "formula"; content: string }) {
  if (kind === "formula") return <Latex className="homework-block-content" source={content} />;
  return (
    <span className="homework-block-content">
      {parsePromptSegments(content).map((segment, index) => (
        segment.type === "math" ? <Latex key={index} source={segment.latex} /> : segment.type === "text" ? <span key={index}>{segment.value}</span> : null
      ))}
    </span>
  );
}
