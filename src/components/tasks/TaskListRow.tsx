import type { ReactNode } from "react";

/**
 * Строка списка заданий: заголовок, условие, слот метаданных и слот справа.
 * Банк кладёт в слоты шильдики и меню; домашка оставляет их пустыми.
 */
export function TaskListRow({
  title,
  statement,
  onOpen,
  leading,
  meta,
  extra,
  trailing,
}: {
  title: ReactNode;
  statement?: string;
  onOpen?: () => void;
  leading?: ReactNode;
  meta?: ReactNode;
  extra?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <li className={`list-row items-start${onOpen ? " task-row" : ""}`}>
      {leading}
      <div className="list-col-grow grid min-w-0 gap-1.5">
        <h3 className="text-base leading-snug">
          {onOpen ? (
            <button className="task-row-title" type="button" onClick={onOpen}>{title}</button>
          ) : title}
        </h3>
        {statement ? <p className="line-clamp-2 text-sm opacity-70">{statement}</p> : null}
        {extra}
        {meta ? <div className="flex flex-wrap items-center gap-1.5">{meta}</div> : null}
      </div>
      {trailing ? <div className="relative z-10">{trailing}</div> : null}
    </li>
  );
}
