import { useEffect, useId, useRef, type ReactNode } from "react";
import { IconX } from "../tasks/icons.tsx";

export default function BoardDialog({ title, busy = false, wide = false, close, children }: { title: string; busy?: boolean; wide?: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => { dialog.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="modal board-dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <div className={`modal-box min-w-0 max-h-[calc(100dvh-2rem)] ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      <header><h2 id={titleId}>{title}</h2><button className="btn btn-ghost btn-square shrink-0" type="button" disabled={busy} onClick={close} aria-label="Закрыть окно"><IconX className="size-5" /></button></header>
      {children}
    </div>
    <form method="dialog" className="modal-backdrop" onSubmit={(event) => { event.preventDefault(); if (!busy) close(); }}><button disabled={busy} aria-label="Закрыть окно" tabIndex={-1}>Закрыть</button></form>
  </dialog>;
}
