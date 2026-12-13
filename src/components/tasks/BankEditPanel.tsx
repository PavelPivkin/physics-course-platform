import { useEffect, useRef, useState } from "react";
import { createTaskSolutionData, normalizeTaskSolutionData, type TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import type { BankRevisionSummary } from "../../lib/bank/types.ts";
import { IconChevronDown, IconChevronUp, IconEllipsis } from "./icons.tsx";
import { SolutionTemplateEditor, type SolutionTab } from "./SolutionTemplateEditor.tsx";

type PreviewMode = "guided" | "template" | "seminar";

const MODES: Array<{ id: PreviewMode; label: string; hint: string }> = [
  { id: "guided", label: "С подсказками", hint: "Эталонная сцена: правится здесь" },
  { id: "template", label: "Без подсказок", hint: "Как увидит ученик без подсказок" },
  { id: "seminar", label: "Семинар", hint: "Карточка и схема без шаблона" },
];

function emit(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Правая панель правки задачи банка на доске: шаблон решения живёт вместе с доской, правки видны сразу. */
export default function BankEditPanel() {
  const [open, setOpen] = useState(() => typeof window !== "undefined" && Boolean(new URLSearchParams(window.location.search).get("edit")));
  const [collapsed, setCollapsed] = useState(false);
  const [title, setTitle] = useState("Задача");
  const [status, setStatus] = useState("Редактируете эталонную сцену");
  const [solution, setSolution] = useState<TaskSolutionData>(createTaskSolutionData);
  const [revisions, setRevisions] = useState<BankRevisionSummary[] | null>(null);
  const [mode, setMode] = useState<PreviewMode>("guided");
  const [tab, setTab] = useState<SolutionTab>("steps");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    const on = (name: string, handler: (event: Event) => void) => {
      window.addEventListener(name, handler);
      return () => window.removeEventListener(name, handler);
    };
    const offs = [
      on("physics:bank-edit-ready", (event) => {
        const detail = (event as CustomEvent<{ title?: string; status?: string; solution?: TaskSolutionData; preview?: boolean }>).detail;
        setOpen(true);
        if (!detail?.preview) setMode("guided");
        if (detail?.title) setTitle(detail.title);
        if (detail?.status) setStatus(detail.status);
        if (detail?.solution) setSolution(normalizeTaskSolutionData(detail.solution));
      }),
      on("physics:bank-edit-status", (event) => {
        const text = (event as CustomEvent<string>).detail;
        if (typeof text === "string") setStatus(text);
      }),
      on("physics:bank-edit-solution", (event) => setSolution(normalizeTaskSolutionData((event as CustomEvent<TaskSolutionData>).detail))),
      on("physics:bank-edit-revisions", (event) => setRevisions((event as CustomEvent<BankRevisionSummary[]>).detail ?? [])),
      on("physics:bank-edit-dirty", () => setDirty(true)),
      on("physics:bank-edit-saved", () => { setDirty(false); setSaving(false); }),
      on("physics:bank-edit-save-failed", () => setSaving(false)),
    ];
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    emit("physics:bank-edit-hello");
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);

  if (!open) return null;

  const choose = (next: PreviewMode) => {
    setMode(next);
    emit("physics:bank-edit-preview", next);
  };
  const save = () => {
    setSaving(true);
    emit("physics:bank-edit-save");
  };
  const loadHistory = () => {
    if (revisions === null) emit("physics:bank-edit-history");
  };
  const readOnly = mode !== "guided";

  return (
    <aside className="bank-edit-panel" data-bank-edit-bar data-collapsed={collapsed || undefined} aria-label="Правка задачи банка">
      <header className="flex items-start gap-2 border-b border-base-content/15 p-3">
        <div className="min-w-0 grow">
          <p className="text-xs uppercase tracking-[0.16em] text-secondary">Правка банка</p>
          <h2 className="truncate text-base" title={title}>{title}</h2>
          <p className="mt-0.5 text-xs opacity-70" role="status">{dirty ? "Есть несохранённые изменения" : status}</p>
        </div>
        <button type="button" className="btn btn-outline btn-square btn-sm" aria-label={collapsed ? "Развернуть панель" : "Свернуть панель"} aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}>
          {collapsed ? <IconChevronDown className="size-5" /> : <IconChevronUp className="size-5" />}
        </button>
      </header>

      {!collapsed && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-base-content/15 p-3">
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={save}>
              {saving ? <span className="loading loading-spinner loading-xs" /> : null}
              Сохранить в банк
            </button>
            <div className="join" role="group" aria-label="Режим просмотра">
              {MODES.map((item) => (
                <button key={item.id} type="button" title={item.hint} aria-pressed={mode === item.id} className={`btn btn-sm join-item ${mode === item.id ? "btn-secondary" : "btn-outline"}`} onClick={() => choose(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <div className="dropdown dropdown-end ml-auto">
              <button type="button" tabIndex={0} className="btn btn-outline btn-square btn-sm" aria-label="Ещё" onClick={loadHistory}>
                <IconEllipsis className="size-5" />
              </button>
              <div tabIndex={0} className="dropdown-content z-30 mt-1 w-72 rounded-box border border-base-content/20 bg-base-200 p-2 shadow-lg">
                <ul className="menu w-full p-0">
                  <li>
                    <button type="button" onClick={() => {
                      if (window.confirm("Удалить сохранённую сцену и собрать её заново из условия и решения задачи?")) emit("physics:bank-edit-reset");
                      (document.activeElement as HTMLElement | null)?.blur();
                    }}>Вернуть автогенерацию</button>
                  </li>
                </ul>
                <p className="menu-title px-3 pt-2">История версий</p>
                {revisions === null && <p className="px-3 py-2 text-sm opacity-70">Загружаем…</p>}
                {revisions?.length === 0 && <p className="px-3 py-2 text-sm opacity-70">Версий пока нет.</p>}
                {revisions && revisions.length > 0 && (
                  <ul className="menu max-h-60 w-full flex-nowrap overflow-y-auto p-0">
                    {revisions.map((item) => (
                      <li key={item.revision}>
                        <button type="button" onClick={() => {
                          if (!window.confirm(`Восстановить ревизию ${item.revision}? Текущее состояние сохранится в истории.`)) return;
                          emit("physics:bank-edit-restore", item.revision);
                          (document.activeElement as HTMLElement | null)?.blur();
                        }}>
                          <span className="grow text-left">Ревизия {item.revision}{item.comment ? ` · ${item.comment}` : ""}</span>
                          <span className="text-xs opacity-60">{item.createdAt ? dateFormat.format(new Date(item.createdAt)) : ""}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          <div className="min-h-0 grow overflow-y-auto overscroll-contain p-3">
            {readOnly ? (
              <div className="alert alert-soft alert-info">
                <span>Это предпросмотр: так задачу увидит ученик. Чтобы править шаблон, вернитесь в режим «С подсказками».</span>
              </div>
            ) : (
              <>
                <p className="mb-3 text-xs opacity-70">Условие берётся из карточки задачи и на доске только читается. Правки шаблона сразу видны на доске.</p>
                <SolutionTemplateEditor value={solution} tab={tab} onTab={setTab} onChange={(next) => { setSolution(next); emit("physics:bank-edit-solution-update", next); }} />
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
