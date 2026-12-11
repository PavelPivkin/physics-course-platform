import { useEffect, useState } from "react";
import { createTaskSolutionData, normalizeTaskSolutionData, type TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import type { BankRevisionSummary } from "../../lib/bank/types.ts";
import { SolutionTemplateEditor } from "./SolutionTemplateEditor.tsx";

type PreviewMode = "guided" | "template" | "seminar";

function emit(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export default function BankEditPanel() {
  const [open, setOpen] = useState(() => typeof window !== "undefined" && Boolean(new URLSearchParams(window.location.search).get("edit")));
  const [title, setTitle] = useState("Задача");
  const [status, setStatus] = useState("Редактируете эталонную сцену");
  const [solution, setSolution] = useState<TaskSolutionData>(createTaskSolutionData);
  const [revisions, setRevisions] = useState<BankRevisionSummary[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onReady = (event: Event) => {
      const detail = (event as CustomEvent<{ title?: string; status?: string; solution?: TaskSolutionData }>).detail;
      setOpen(true);
      if (detail?.title) setTitle(detail.title);
      if (detail?.status) setStatus(detail.status);
      if (detail?.solution) setSolution(normalizeTaskSolutionData(detail.solution));
    };
    const onStatus = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (typeof text === "string") setStatus(text);
    };
    const onSolution = (event: Event) => {
      setSolution(normalizeTaskSolutionData((event as CustomEvent<TaskSolutionData>).detail));
    };
    const onRevisions = (event: Event) => {
      setRevisions((event as CustomEvent<BankRevisionSummary[]>).detail ?? []);
    };
    emit("physics:bank-edit-hello");
    window.addEventListener("physics:bank-edit-ready", onReady);
    window.addEventListener("physics:bank-edit-status", onStatus);
    window.addEventListener("physics:bank-edit-solution", onSolution);
    window.addEventListener("physics:bank-edit-revisions", onRevisions);
    return () => {
      window.removeEventListener("physics:bank-edit-ready", onReady);
      window.removeEventListener("physics:bank-edit-status", onStatus);
      window.removeEventListener("physics:bank-edit-solution", onSolution);
      window.removeEventListener("physics:bank-edit-revisions", onRevisions);
    };
  }, []);

  if (!open) return null;

  const preview = (mode: PreviewMode) => {
    setBusy(true);
    emit("physics:bank-edit-preview", mode);
    window.setTimeout(() => setBusy(false), 400);
  };

  return (
    <details className="bank-edit-bar" data-bank-edit-bar open>
      <summary>
        <span>Правка банка · {title}</span>
        <small data-bank-edit-status role="status">{status}</small>
      </summary>
      <nav aria-label="Действия правки банка" className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { setBusy(true); emit("physics:bank-edit-save"); window.setTimeout(() => setBusy(false), 800); }}>Сохранить в банк</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => emit("physics:bank-edit-reset")}>Вернуть автогенерацию</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => preview("guided")}>Предпросмотр: с подсказками</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => preview("template")}>Без подсказок</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => preview("seminar")}>Семинар</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => emit("physics:bank-edit-history")}>История версий</button>
      </nav>
      {revisions.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {revisions.map((item) => (
            <li key={item.revision}>
              <button type="button" className="btn btn-outline btn-sm w-full justify-start" onClick={() => emit("physics:bank-edit-restore", item.revision)}>
                Ревизия {item.revision}{item.comment ? ` · ${item.comment}` : ""}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 opacity-80">Текст условия берётся из карточки задачи и на сцене только читается. Рисунок и шаблон сохраняются в банк.</p>
      <div className="mt-4 border-t border-base-content/20 pt-3">
        <p className="mb-2 text-base">Шаблон решения</p>
        <SolutionTemplateEditor
          value={solution}
          onChange={(next) => {
            setSolution(next);
            emit("physics:bank-edit-solution-update", next);
          }}
        />
      </div>
    </details>
  );
}
