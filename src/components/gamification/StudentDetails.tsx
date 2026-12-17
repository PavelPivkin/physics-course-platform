import { useEffect, useMemo, useRef, useState } from "react";
import type { Friend } from "../../types/social.ts";
import { countsLabel } from "../../lib/oge/project.ts";
import { examPracticeItems } from "../../lib/oge/items.ts";
import { TaskRows } from "../groups/GroupProgress.tsx";
import { StudentHomework } from "../groups/GroupHomework.tsx";
import { OrbitLoader } from "./OrbitLoader.tsx";
import { useLoad } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";

export type StudentAction = "analytics" | "homework" | "rename";

function StudentAnalytics({ studentId, base }: { studentId: string; base: string }) {
  const { account } = useAccount();
  const loaded = useLoad(() => account.client!.rosterStudentOgeProgress(studentId), 30_000);
  const catalog = useMemo(() => examPracticeItems(), []);
  const data = loaded.data;
  return (
    <section className="social-card min-w-0" aria-label="Аналитика ученика">
      <h2>Прогресс по ОГЭ</h2>
      <p className="social-lead">По каждому номеру — сколько заданий решено верно и какой первичный балл. Откройте номер, чтобы увидеть задания для повторения.</p>
      {loaded.loading && <div role="status"><OrbitLoader label="Считаем прогресс…" /></div>}
      {loaded.error && <p className="text-error" role="alert">{loaded.error}</p>}
      {data && <>
        <p className="social-hint">
          {data.student.hasAutoAttempts ? `Сейчас ${data.student.primary} из 39, отметка ${data.student.mark}` : "Автопопыток по бланку пока нет"}
          {data.student.firstTryTotal > 0 && ` · с первой попытки без ошибки ${countsLabel(data.student.firstTryCorrect, data.student.firstTryTotal)}`}
        </p>
        <TaskRows tasks={data.tasks} mode="student" base={base} catalog={catalog} />
      </>}
    </section>
  );
}

export function StudentDetails({ student, initialView, base, onBack }: {
  student: Friend;
  initialView: "analytics" | "homework";
  base: string;
  onBack: () => void;
}) {
  const [view, setView] = useState(initialView);
  return (
    <div className="grid min-w-0 gap-4">
      <header className="grid min-w-0 gap-3">
        <button className="btn btn-ghost justify-self-start" type="button" onClick={onBack}>← К ученикам</button>
        <h2 className="break-words [overflow-wrap:anywhere]">{student.label || student.displayName}</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Раздел ученика">
          <button className={`btn btn-sm ${view === "analytics" ? "btn-active" : "btn-outline"}`} type="button" aria-pressed={view === "analytics"} onClick={() => setView("analytics")}>Аналитика</button>
          <button className={`btn btn-sm ${view === "homework" ? "btn-active" : "btn-outline"}`} type="button" aria-pressed={view === "homework"} onClick={() => setView("homework")}>Домашние работы</button>
        </div>
      </header>
      {view === "analytics" ? <StudentAnalytics studentId={student.id} base={base} /> : <StudentHomework studentId={student.id} base={base} />}
    </div>
  );
}

export function StudentNameDialog({ student, onClose, onSaved }: { student: Friend; onClose: () => void; onSaved: () => Promise<void> }) {
  const { account } = useAccount();
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(student.label ?? student.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await account.client!.setStudentLabel(student.id, name.trim() || null);
      await onSaved();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить имя");
    } finally { setBusy(false); }
  };
  return (
    <dialog ref={ref} className="modal" aria-labelledby="student-name-title" onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={onClose}>
      <div className="modal-box max-w-lg [overflow-wrap:anywhere]">
        <h2 id="student-name-title" className="text-lg">Редактировать имя ученика</h2>
        <form className="grid min-w-0 gap-4 pt-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <label className="grid min-w-0 gap-2">
            <span>Имя в вашем списке</span>
            <input className="input w-full min-w-0" autoFocus autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} disabled={busy} />
          </label>
          <p className="text-sm text-base-content/70">Это имя видите только вы. Пустое поле вернёт имя из профиля ученика: {student.displayName}.</p>
          {error && <p className="text-error" role="alert">{error}</p>}
          <div className="modal-action flex-wrap">
            <button className="btn" type="button" disabled={busy} onClick={onClose}>Отмена</button>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Сохраняем…" : "Сохранить"}</button>
          </div>
        </form>
      </div>
      <form method="dialog" className="modal-backdrop"><button disabled={busy}>Закрыть</button></form>
    </dialog>
  );
}
