import { useEffect, useMemo, useState } from "react";
import { ogeTaskLabel } from "../../data/ogeExam.ts";
import { examPracticeItems } from "../../lib/oge/items.ts";
import { countsLabel, type GroupOgeStudentSummary, type OgeItemProgress, type OgeTaskProgress } from "../../lib/oge/project.ts";
import { plural, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

function statusLabel(status: OgeItemProgress["status"]): string {
  if (status === "solved") return "решено";
  if (status === "needs_work") return "есть ошибки";
  if (status === "submitted_ungraded") return "сдано, балл не ставили";
  return "ещё не решено";
}

function ItemList({ items, base }: { items: OgeItemProgress[]; base: string }) {
  const pending = items.filter((item) => item.status === "not_started" || item.status === "needs_work" || item.status === "submitted_ungraded");
  const shown = pending.length ? pending : items;
  return (
    <ul className="oge-item-list">
      {shown.map((item) => (
        <li key={item.id}>
          <a href={`${base}${item.href}`}>{item.title}</a>
          <span>
            {item.total > 0 ? `${countsLabel(item.correct, item.total)} · ` : ""}
            {statusLabel(item.status)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TaskRows({
  tasks,
  mode,
  studentsNever,
  studentsTotal,
  base,
  catalog,
}: {
  tasks: OgeTaskProgress[];
  mode: "group" | "student";
  studentsNever?: number[];
  studentsTotal?: number;
  base: string;
  catalog: ReturnType<typeof examPracticeItems>;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="oge-progress-list">
      {tasks.map((task, index) => {
        const never = studentsNever?.[index] ?? 0;
        const items = mode === "student"
          ? task.items
          : catalog.filter((item) => item.ogeTask === task.number).map((item) => ({
            id: item.id,
            title: item.title,
            href: item.href,
            kind: item.kind,
            status: "not_started" as const,
            correct: 0,
            total: 0,
          }));
        return (
          <li key={task.number}>
            <button
              type="button"
              className={`oge-row${open === task.number ? " is-open" : ""}`}
              aria-expanded={open === task.number}
              onClick={() => setOpen(open === task.number ? null : task.number)}
            >
              <span className="oge-row-head">
                <strong>{ogeTaskLabel(task.number)}</strong>
                <span className="oge-row-meta">
                  {task.total > 0 ? countsLabel(task.correct, task.total) : "пока нет попыток"}
                </span>
                <span className="oge-row-meta">
                  {task.average == null ? `0 из ${task.max}` : `${task.average} из ${task.max}`}
                </span>
                {mode === "group" && studentsTotal != null && (
                  <span className="oge-row-meta">ещё не решали: {never} {plural(never, "ученик", "ученика", "учеников")}</span>
                )}
              </span>
            </button>
            {open === task.number && (
              mode === "group"
                ? (
                  <ul className="oge-item-list">
                    {items.map((item) => (
                      <li key={item.id}>
                        <a href={`${base}${item.href}`}>{item.title}</a>
                      </li>
                    ))}
                  </ul>
                )
                : <ItemList items={items} base={base} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function StudentPicker({
  students,
  selected,
  onSelect,
}: {
  students: GroupOgeStudentSummary[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <div className="tag-filter" role="group" aria-label="Чей прогресс показать">
      <button type="button" className={`tag-chip${selected == null ? " is-active" : ""}`} aria-pressed={selected == null} onClick={() => onSelect(null)}>Вся группа</button>
      {students.map((student) => (
        <button
          key={student.userId}
          type="button"
          className={`tag-chip${selected === student.userId ? " is-active" : ""}`}
          aria-pressed={selected === student.userId}
          onClick={() => onSelect(student.userId)}
        >
          {student.label || student.displayName}
        </button>
      ))}
    </div>
  );
}

/** Учительский разбор по номерам бланка ОГЭ: группа целиком или один ученик. */
export default function GroupProgress({
  groupId,
  base,
  selectedUserId,
  onSelectUser,
}: {
  groupId: string;
  base: string;
  selectedUserId: string | null;
  onSelectUser: (id: string | null) => void;
}) {
  const { account } = useAccount();
  const api = account.client!;
  const group = useLoad(() => api.groupOgeProgress(groupId), 30_000);
  const [studentTasks, setStudentTasks] = useState<OgeTaskProgress[] | null>(null);
  const [studentError, setStudentError] = useState("");
  const [studentLoading, setStudentLoading] = useState(false);

  useEffect(() => {
    if (!selectedUserId) {
      setStudentTasks(null);
      setStudentError("");
      return;
    }
    let cancelled = false;
    setStudentLoading(true);
    setStudentError("");
    void api.studentOgeProgress(groupId, selectedUserId).then(
      (result) => {
        if (cancelled) return;
        setStudentTasks(result.tasks);
        setStudentLoading(false);
      },
      (error) => {
        if (cancelled) return;
        setStudentTasks(null);
        setStudentError(error instanceof Error ? error.message : "Не удалось загрузить разбор ученика");
        setStudentLoading(false);
      },
    );
    return () => { cancelled = true; };
  }, [api, groupId, selectedUserId]);

  const data = group.data;
  const selected = data?.students.find((student) => student.userId === selectedUserId) ?? null;
  const catalog = useMemo(() => examPracticeItems(), []);

  return (
    <section className="social-card" aria-label="Прогресс по номерам ОГЭ">
      <div className="social-card-head">
        <h2>Прогресс по ОГЭ</h2>
      </div>
      <p className="social-lead">По каждому номеру бланка видно, сколько раз решили верно и какой первичный балл из максимума. По слабым номерам готовят занятие.</p>
      {group.loading && <p className="social-empty" role="status">Считаем прогресс…</p>}
      {group.error && <p className="room-error" role="alert">{group.error}</p>}
      {data && data.students.length === 0 && !group.loading && (
        <p className="social-empty">Когда в группе появятся ученики, здесь будет разбор по номерам 1–22.</p>
      )}
      {data && data.students.length > 0 && (
        <>
          <StudentPicker students={data.students} selected={selectedUserId} onSelect={onSelectUser} />
          {selected && (
            <p className="social-hint">
              {selected.label || selected.displayName}: {selected.hasAutoAttempts ? `сейчас ${selected.primary} из 39, отметка ${selected.mark}` : "автопопыток по бланку пока нет"}
              {selected.firstTryTotal > 0 ? ` · с первой попытки без ошибки ${countsLabel(selected.firstTryCorrect, selected.firstTryTotal)}` : ""}
            </p>
          )}
          {studentLoading && <p className="social-empty" role="status">Загружаем разбор ученика…</p>}
          {studentError && <p className="room-error" role="alert">{studentError}</p>}
          {selectedUserId && studentTasks ? (
            <TaskRows tasks={studentTasks} mode="student" base={base} catalog={catalog} />
          ) : !selectedUserId ? (
            <TaskRows
              tasks={data.tasks.map((row) => ({
                number: row.number,
                max: row.max,
                correct: row.correct,
                total: row.total,
                average: row.averageProjected,
                projected: row.averageProjected == null ? 0 : Math.round(row.averageProjected),
                items: [],
              }))}
              mode="group"
              studentsNever={data.tasks.map((row) => row.studentsNever)}
              studentsTotal={data.students.length}
              base={base}
              catalog={catalog}
            />
          ) : null}
          {!selectedUserId && (
            <p className="social-hint">Откройте номер, чтобы увидеть задания, которые ещё нужно прорешать. Разбор конкретного ученика — по его имени выше или из вкладки «Ученики».</p>
          )}
        </>
      )}
    </section>
  );
}
