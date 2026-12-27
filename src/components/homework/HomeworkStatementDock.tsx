import { useEffect, useRef, useState } from "react";
import { IconDocumentText, IconX } from "../tasks/icons.tsx";

export function HomeworkStatementDock({ title, statement }: { title: string; statement: string }) {
  const cardRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [reserved, setReserved] = useState(0);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const measure = () => setReserved(card.offsetHeight);
    measure();
    const observer = new IntersectionObserver(([entry]) => {
      setCollapsed(!entry?.isIntersecting);
    }, { threshold: 0.15, rootMargin: "-72px 0px 0px 0px" });
    observer.observe(card);
    const resize = new ResizeObserver(measure);
    resize.observe(card);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, [statement, title]);

  return (
    <div className="homework-statement-dock" style={collapsed ? { minHeight: reserved } : undefined}>
      <article ref={cardRef} className={`homework-statement-card${collapsed ? " is-collapsed" : ""}`}>
        <h2 className="text-xl leading-snug">{title}</h2>
        {statement && statement !== title && (
          <p className="whitespace-pre-wrap text-base leading-relaxed">{statement}</p>
        )}
      </article>
      {collapsed && (
        <button
          className="btn btn-circle homework-statement-icon"
          type="button"
          aria-label="Открыть условие задачи"
          onClick={() => dialogRef.current?.showModal()}
        >
          <IconDocumentText className="size-6" />
        </button>
      )}
      <dialog ref={dialogRef} className="modal">
        <div className="modal-box grid gap-3">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-lg leading-snug">{title}</h3>
            <form method="dialog">
              <button className="btn btn-ghost btn-circle btn-sm" type="submit" aria-label="Закрыть условие">
                <IconX className="size-5" />
              </button>
            </form>
          </div>
          {statement && <p className="whitespace-pre-wrap text-base leading-relaxed">{statement}</p>}
        </div>
        <form method="dialog" className="modal-backdrop"><button type="submit">Закрыть</button></form>
      </dialog>
    </div>
  );
}
