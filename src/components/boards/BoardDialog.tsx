import { useEffect, useRef, type ReactNode } from "react";

export default function BoardDialog({ title, busy = false, close, children }: { title: string; busy?: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => { dialog.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="board-dialog" aria-labelledby="board-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <header><h2 id="board-dialog-title">{title}</h2><button type="button" disabled={busy} onClick={close} aria-label="Закрыть окно">Закрыть</button></header>
    {children}
  </dialog>;
}
