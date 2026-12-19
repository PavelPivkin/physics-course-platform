import { useEffect, useMemo, useState } from "react";
import { formatTitle } from "../../data/itemCatalog.ts";
import { bankKindTitle } from "../../lib/bank/format.ts";
import { hasBankFilters, toBankCard } from "../../lib/bank/query.ts";
import type { BankItemCard, BankKind } from "../../lib/bank/types.ts";
import {
  describeHomeworkSource,
  formatHomeworkDue,
  homeworkCellLabel,
  homeworkProgressLabel,
  homeworkStatusLabel,
  sortHomeworkDraftItems,
  summarizeHomeworkProgress,
} from "../../lib/groups/homework.ts";
import type {
  AssignmentItem,
  AssignmentItemDraft,
  AssignmentItemStatus,
  AssignmentStatus,
  AssignmentStudentProgress,
  Group,
} from "../../types/social.ts";
import { plural, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";
import BankFilters from "../tasks/BankFilters.tsx";
import { usePublishedBankList } from "../tasks/usePublishedBankList.ts";

type HomeworkTarget = Pick<Group, "role" | "archived"> & (
  | { groupId: string; studentId?: never }
  | { studentId: string; groupId?: never }
);

type View = { kind: "list" } | { kind: "edit"; id: string } | { kind: "progress"; id: string };

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function statusChip(status: AssignmentStatus): string {
  if (status === "published") return "social-chip is-good";
  if (status === "closed") return "social-chip is-them";
  return "social-chip";
}

function NotifyHint({ base }: { base: string }) {
  const { state } = useAccount();
  const me = state.me;
  if (!me || (me.notifyEnabled && me.notifyChannel === "max")) return null;
  return (
    <p className="social-hint">
      Чтобы не пропустить новую работу и срок, <a href={`${base}profile/`}>включите уведомления в боте</a> в профиле.
    </p>
  );
}

function AssignmentList({
  target, base, onEdit, onProgress, onCreated,
}: {
  target: HomeworkTarget;
  base: string;
  onEdit: (id: string) => void;
  onProgress: (id: string) => void;
  onCreated: (id: string) => void;
}) {
  const { account } = useAccount();
  const api = account.client!;
  const list = useLoad(() => (target.studentId ? api.studentAssignments(target.studentId) : api.groupAssignments(target.groupId!)).then((result) => result.assignments), 20_000);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const isTeacher = target.role === "teacher";
  const assignments = list.data ?? [];

  const create = async () => {
    setBusy(true);
    setProblem("");
    try {
      const created = await (target.studentId ? api.createStudentAssignment(target.studentId, { title: title.trim() }) : api.createAssignment(target.groupId!, { title: title.trim() }));
      setTitle("");
      await list.reload();
      onCreated(created.id);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось создать работу");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="social-card" aria-label="Домашние работы">
      <div className="social-card-head">
        <h2>Домашние работы</h2>
        {assignments.length > 0 && <span className="social-chip">{assignments.length} {plural(assignments.length, "работа", "работы", "работ")}</span>}
      </div>
      <p className="social-lead">
        {isTeacher
          ? "Соберите работу из банка: короткие вопросы проверятся сами, задачи на доске и офлайн вы подтвердите."
          : "Работы группы: решите вопросы, откройте доску или отметьте офлайн-пункт."}
      </p>
      {!isTeacher && <NotifyHint base={base} />}
      {isTeacher && !target.archived && (
        <form className="invite-add" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <label>
            <span>Название</span>
            <input className="input w-full min-w-0" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} autoComplete="off" placeholder="Например, рычаг и моменты" />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy || !title.trim()}>Новая работа</button>
        </form>
      )}
      {problem && <p className="room-error" role="alert">{problem}</p>}
      {list.loading && <p className="social-empty" role="status">Загружаем работы…</p>}
      {list.error && <p className="room-error" role="alert">{list.error}</p>}
      {!list.loading && !assignments.length && !list.error && (
        <p className="social-empty">{isTeacher ? "Работ пока нет. Создайте первую выше." : "Преподаватель ещё не выдал домашнюю работу."}</p>
      )}
      {assignments.length > 0 && (
        <ul className="group-list">
          {assignments.map((item) => (
            <li key={item.id}>
              <button
                className="group-card"
                type="button"
                onClick={() => {
                  if (isTeacher && item.status === "draft") onEdit(item.id);
                  else if (isTeacher) onProgress(item.id);
                  else window.location.assign(`${base}homework/?id=${encodeURIComponent(item.id)}`);
                }}
              >
                <strong className="friend-name">{item.title}</strong>
                <span className="friend-badges">
                  <span className={statusChip(item.status)}>{homeworkStatusLabel(item.status)}</span>
                  <span className="social-chip">{item.itemCount} {plural(item.itemCount, "пункт", "пункта", "пунктов")}</span>
                </span>
                <span className="friend-meta">
                  <span>Срок: {formatHomeworkDue(item.dueAt)}</span>
                  {item.myRequiredCount !== undefined && (
                    <span>{item.myCompleted ? "Готово" : `Сделано ${item.myConfirmedCount ?? 0} из ${item.myRequiredCount}`}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function homeworkSourceKind(kind: BankKind): "board_task" | "question" {
  return kind === "board" ? "board_task" : "question";
}

function Constructor({
  id, target, base, onBack, onPublished,
}: {
  id: string;
  target: HomeworkTarget;
  base: string;
  onBack: () => void;
  onPublished: (id: string) => void;
}) {
  const { account } = useAccount();
  const api = account.client!;
  const loaded = useLoad(() => api.assignment(id));
  const bank = usePublishedBankList({ base });
  const [knownCards, setKnownCards] = useState<Record<string, BankItemCard>>({});
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [offline, setOffline] = useState("");
  const [draftItems, setDraftItems] = useState<AssignmentItemDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const assignment = loaded.data;

  const items = draftItems ?? (assignment?.items.map((item) => ({
    sourceKind: item.sourceKind, sourceId: item.sourceId, sourceRevision: item.sourceRevision, mode: item.mode, required: item.required, points: item.points,
  })) ?? []);

  useEffect(() => {
    if (!assignment) return;
    setTitle(assignment.title);
    setDueAt(toLocalInput(assignment.dueAt));
    setDraftItems(null);
  }, [assignment?.id]);

  useEffect(() => {
    setKnownCards((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of bank.items) {
        if (next[item.id] !== item) {
          next[item.id] = item;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [bank.items]);

  useEffect(() => {
    const ids = (assignment?.items ?? []).filter((item) => item.sourceKind !== "offline").map((item) => item.sourceId);
    if (!ids.length) return;
    let gone = false;
    void bank.repo.getMany(ids).then((found) => {
      if (gone) return;
      setKnownCards((prev) => {
        const next = { ...prev };
        for (const item of found) next[item.id] = toBankCard(item);
        return next;
      });
    });
    return () => { gone = true; };
  }, [assignment?.id, bank.repo]);

  const selected = new Set(items.map((item) => `${item.sourceKind}:${item.sourceId}`));

  const sync = (next: AssignmentItemDraft[]) => setDraftItems(sortHomeworkDraftItems(next));

  const toggleCatalog = (item: BankItemCard) => {
    const sourceKind = homeworkSourceKind(item.kind);
    const key = `${sourceKind}:${item.id}`;
    if (selected.has(key)) sync(items.filter((entry) => `${entry.sourceKind}:${entry.sourceId}` !== key));
    else sync([...items, { sourceKind, sourceId: item.id, required: true, points: 1 }]);
  };

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    await api.updateAssignment(id, { title: title.trim(), dueAt: fromLocalInput(dueAt) });
    await api.setAssignmentItems(id, items);
    await loaded.reload();
    setDraftItems(null);
  });

  const publish = () => run(async () => {
    await api.updateAssignment(id, { title: title.trim(), dueAt: fromLocalInput(dueAt) });
    await api.setAssignmentItems(id, items);
    await api.publishAssignment(id);
    onPublished(id);
  });

  if (loaded.loading) return <p className="social-empty" role="status">Открываем конструктор…</p>;
  if (!assignment) return <p className="room-error" role="alert">{loaded.error || "Работа не найдена."}</p>;

  return (
    <section className="social-card" aria-label="Конструктор домашней работы">
      <div className="social-card-head">
        <button className="btn btn-ghost btn-sm" type="button" onClick={onBack}>← К списку</button>
      </div>
      <h2>Собрать работу</h2>
      <p className="social-lead">Сначала короткие вопросы, потом задачи на доске, в конце офлайн. После публикации пункты уже не меняются.</p>
      <form className="invite-add homework-meta" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label>
          <span>Название</span>
          <input className="input w-full min-w-0" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} autoComplete="off" />
        </label>
        <label>
          <span>Срок сдачи</span>
          <input className="input w-full min-w-0" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
        </label>
      </form>

      <h3 className="homework-subhead">Пункты ({items.length})</h3>
      {items.length === 0 ? <p className="social-empty">Пока пусто. Отметьте задания в банке ниже или добавьте офлайн-пункт.</p> : (
        <ul className="homework-item-list">
          {items.map((item, index) => {
            const extra = describeHomeworkSource(item);
            const card = knownCards[item.sourceId];
            const kindLabel = item.sourceKind === "offline"
              ? "Офлайн"
              : item.sourceKind === "board_task"
                ? "Доска"
                : card
                  ? bankKindTitle(card.kind)
                  : formatTitle(extra.formatId === "offline" ? "written" : extra.formatId);
            return (
              <li key={`${item.sourceKind}:${item.sourceId}`} className="homework-item-row">
                <div>
                  <strong>{index + 1}. {card?.title ?? extra.title}</strong>
                  <p className="friend-meta">
                    <span>{kindLabel}</span>
                    <span>{item.required ? "обязательный" : "необязательный"}</span>
                  </p>
                </div>
                <div className="member-actions">
                  <button className="btn btn-outline h-auto min-h-10 max-w-full whitespace-normal" type="button" onClick={() => sync(items.map((entry, entryIndex) => entryIndex === index ? { ...entry, required: !entry.required } : entry))}>
                    {item.required ? "Сделать необязательным" : "Сделать обязательным"}
                  </button>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => sync(items.filter((_, entryIndex) => entryIndex !== index))}>Убрать</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="invite-add"
        onSubmit={(event) => {
          event.preventDefault();
          const text = offline.trim();
          if (!text) return;
          sync([...items, { sourceKind: "offline", sourceId: text, required: true, points: 1 }]);
          setOffline("");
        }}
      >
        <label>
          <span>Офлайн-пункт</span>
          <input className="input w-full min-w-0" value={offline} onChange={(event) => setOffline(event.target.value)} maxLength={300} placeholder="Например, измерить температуру остывающего чая" />
        </label>
        <button className="btn btn-outline" type="submit" disabled={!offline.trim()}>Добавить офлайн</button>
      </form>

      <h3 className="homework-subhead">Банк заданий</h3>
      <BankFilters query={bank.query} facets={bank.facets} onChange={bank.patchQuery} onReset={bank.resetQuery} panelId="homework-task-filter-panel" />
      {bank.error && <p className="room-error" role="alert">{bank.error}</p>}
      {bank.loading && !bank.items.length && <p className="social-empty" role="status">Подбираем задания…</p>}
      <ul className="homework-catalog">
        {bank.items.map((item) => {
          const sourceKind = homeworkSourceKind(item.kind);
          const on = selected.has(`${sourceKind}:${item.id}`);
          return (
            <li key={item.id}>
              <button type="button" className={`homework-catalog-card${on ? " is-selected" : ""}`} onClick={() => toggleCatalog(item)} aria-pressed={on}>
                <span className="friend-badges">
                  {item.ogeTask && <span className="social-chip">№ {item.ogeTask}</span>}
                  <span className="social-chip">{bankKindTitle(item.kind)}</span>
                  <span className="social-chip">{item.kind === "board" ? "Доска" : "Автопроверка"}</span>
                </span>
                <strong>{item.title}</strong>
                <p>{item.statement}</p>
              </button>
            </li>
          );
        })}
      </ul>
      {bank.hasMore && (
        <div className="flex flex-col items-center gap-2">
          <p className="social-hint">Показано {bank.items.length} из {bank.total}</p>
          <button className="btn btn-outline" type="button" disabled={bank.loading} onClick={() => void bank.loadMore()}>
            {bank.loading ? <span className="loading loading-spinner loading-sm" /> : null} Показать ещё
          </button>
        </div>
      )}
      {!bank.loading && !bank.items.length && !bank.error && (
        <p className="tag-filter-empty">{hasBankFilters(bank.query) ? "По этому фильтру записей пока нет." : "В банке пока нет задач."}</p>
      )}

      {problem && <p className="room-error" role="alert">{problem}</p>}
      <div className="member-actions">
        <button className="btn btn-outline" type="button" disabled={busy || target.archived} onClick={() => void save()}>Сохранить черновик</button>
        <button className="btn btn-primary" type="button" disabled={busy || target.archived || items.length === 0} onClick={() => void publish()}>Опубликовать</button>
      </div>
    </section>
  );
}

function ReviewActions({
  busy, status, reviewNote, onConfirm, onReturn,
}: {
  busy: boolean;
  status: string;
  reviewNote: string | null;
  onConfirm: () => void;
  onReturn: (note: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  if (status === "returned" && reviewNote) {
    return <p className="homework-return-note"><span>Что поправить</span>{reviewNote}</p>;
  }
  if (status !== "submitted") return null;
  if (!open) {
    return (
      <span className="member-actions">
        <button className="btn btn-primary" type="button" disabled={busy} onClick={onConfirm}>Принять</button>
        <button className="btn btn-outline" type="button" disabled={busy} onClick={() => { setNote(""); setOpen(true); }}>Вернуть</button>
      </span>
    );
  }
  return (
    <form
      className="homework-return-form"
      onSubmit={(event) => {
        event.preventDefault();
        const text = note.trim();
        if (!text) return;
        void onReturn(text).then((ok) => { if (ok) setOpen(false); });
      }}
    >
      <label>
        <span>Что поправить</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={400}
          rows={3}
          required
          placeholder="Например, в равновесии моменты не равны"
        />
      </label>
      <span className="member-actions">
        <button className="btn btn-outline" type="submit" disabled={busy || !note.trim()}>Вернуть с пояснением</button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => setOpen(false)}>Отмена</button>
      </span>
    </form>
  );
}

function cellClass(status: AssignmentItemStatus, selected: boolean): string {
  const tone = status === "confirmed" ? " is-done" : status === "submitted" ? " is-wait" : status === "returned" ? " is-back" : "";
  return `homework-cell${tone}${selected ? " is-selected" : ""}`;
}

function itemOf(student: AssignmentStudentProgress, itemId: string) {
  return student.items.find((item) => item.itemId === itemId);
}

function ProgressTable({
  items,
  students,
  busy,
  onReview,
  personal = false,
}: {
  personal?: boolean;
  items: AssignmentItem[];
  students: AssignmentStudentProgress[];
  busy: boolean;
  onReview: (userId: string, itemId: string, action: "confirm" | "return", note?: string) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<{ userId: string; itemId: string } | null>(null);
  const summary = useMemo(
    () => summarizeHomeworkProgress(students, items.map((item) => item.id)),
    [items, students],
  );
  const selectedStudent = students.find((student) => student.userId === selected?.userId);
  const selectedDef = items.find((item) => item.id === selected?.itemId);
  const selectedItem = selected && selectedStudent ? itemOf(selectedStudent, selected.itemId) : undefined;
  const reviewable = Boolean(selectedDef && selectedDef.mode === "offline" && selectedItem && (selectedItem.status === "submitted" || selectedItem.status === "returned"));

  return (
    <div className="homework-progress">
      <p className="friend-badges">
        <span className={`social-chip${summary.completedCount === summary.studentCount && summary.studentCount ? " is-good" : ""}`}>
          Сдали {summary.completedCount} из {summary.studentCount}
        </span>
        {summary.waitingCount > 0 && (
          <span className="social-chip is-pair">Ждут проверки: {summary.waitingCount}</span>
        )}
      </p>
      <ol className="homework-progress-legend">
        {items.map((item, index) => (
          <li key={item.id}><span>{index + 1}.</span> {item.title}</li>
        ))}
      </ol>
      <div className="homework-progress-wrap">
        <table className="homework-progress-table">
          <caption>Сдача по ученикам и пунктам работы</caption>
          <thead>
            <tr>
              <th scope="col">Ученик</th>
              <th scope="col">Итого</th>
              {items.map((item, index) => (
                <th key={item.id} scope="col" title={item.title}>{index + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!personal && <tr className="homework-progress-group">
              <th scope="row">Группа</th>
              <td>{summary.completedCount} из {summary.studentCount}</td>
              {summary.itemConfirmed.map((count, index) => (
                <td key={items[index]?.id ?? index}>{count} из {summary.studentCount}</td>
              ))}
            </tr>}
            {students.map((student) => {
              const name = student.label || student.displayName;
              return (
                <tr key={student.userId}>
                  <th scope="row">{name}</th>
                  <td>
                    <span className={student.completed ? "homework-total is-done" : "homework-total"}>
                      {student.completed ? "сдал(а)" : `${student.confirmedCount} из ${student.requiredCount}`}
                    </span>
                  </td>
                  {items.map((def) => {
                    const item = itemOf(student, def.id);
                    const status = item?.status ?? "open";
                    const canReview = def.mode === "offline" && (status === "submitted" || status === "returned");
                    const isSelected = selected?.userId === student.userId && selected.itemId === def.id;
                    const label = `${name}: ${def.title} — ${homeworkProgressLabel(status)}`;
                    if (!canReview) {
                      return (
                        <td key={def.id}>
                          <span className={cellClass(status, false)} title={label}>{homeworkCellLabel(status)}</span>
                        </td>
                      );
                    }
                    return (
                      <td key={def.id}>
                        <button
                          type="button"
                          className={cellClass(status, isSelected)}
                          aria-pressed={isSelected}
                          aria-label={label}
                          onClick={() => setSelected(isSelected ? null : { userId: student.userId, itemId: def.id })}
                        >
                          {homeworkCellLabel(status)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {reviewable && selectedStudent && selectedDef && selectedItem && (
        <div className="homework-progress-review">
          <p>
            <strong>{selectedStudent.label || selectedStudent.displayName}</strong>
            {" · "}
            {selectedDef.title}
            {" — "}
            {homeworkProgressLabel(selectedItem.status)}
          </p>
          <ReviewActions
            busy={busy}
            status={selectedItem.status}
            reviewNote={selectedItem.reviewNote}
            onConfirm={() => void onReview(selectedStudent.userId, selectedDef.id, "confirm")}
            onReturn={(note) => onReview(selectedStudent.userId, selectedDef.id, "return", note)}
          />
        </div>
      )}
    </div>
  );
}

function ProgressView({ id, target, base, onBack }: { id: string; target: HomeworkTarget; base: string; onBack: () => void }) {
  const { account } = useAccount();
  const api = account.client!;
  const assignmentLoad = useLoad(() => api.assignment(id));
  const progressLoad = useLoad(() => api.assignmentProgress(id), 15_000);
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const assignment = assignmentLoad.data;
  const progress = progressLoad.data;

  useEffect(() => {
    if (!assignment) return;
    setDueAt(toLocalInput(assignment.dueAt));
  }, [assignment?.id]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      await Promise.all([assignmentLoad.reload(), progressLoad.reload()]);
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось обновить");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (assignmentLoad.loading || progressLoad.loading) return <p className="social-empty" role="status">Смотрим, кто уже сдал…</p>;
  if (!assignment || !progress || progress.role !== "teacher") {
    return <p className="room-error" role="alert">{assignmentLoad.error || progressLoad.error || "Нет доступа."}</p>;
  }

  return (
    <section className="social-card" aria-label="Прогресс домашней работы">
      <div className="social-card-head">
        <button className="btn btn-ghost btn-sm" type="button" onClick={onBack}>← К списку</button>
        <a className="btn btn-outline" href={`${base}homework/?id=${encodeURIComponent(id)}`}>Открыть как ученик</a>
      </div>
      <h2>{assignment.title}</h2>
      <p className="friend-badges">
        <span className={statusChip(assignment.status)}>{homeworkStatusLabel(assignment.status)}</span>
        <span className="social-chip">Срок: {formatHomeworkDue(assignment.dueAt)}</span>
      </p>
      {assignment.status === "published" && !target.archived && (
        <form className="invite-add" onSubmit={(event) => { event.preventDefault(); void run(() => api.updateAssignment(id, { dueAt: fromLocalInput(dueAt) })); }}>
          <label>
            <span>Срок сдачи</span>
            <input className="input w-full min-w-0" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
          </label>
          <button className="btn btn-outline" type="submit" disabled={busy}>Сдвинуть срок</button>
          <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void run(() => api.updateAssignment(id, { status: "closed" }))}>Закрыть работу</button>
        </form>
      )}
      {progress.students.length === 0 ? <p className="social-empty">В группе пока нет учеников.</p> : (
        <ProgressTable
          items={progress.items}
          personal={Boolean(target.studentId)}
          students={progress.students}
          busy={busy}
          onReview={(userId, itemId, action, note) => run(() => api.reviewAssignmentItem(id, itemId, { action, userId, note }))}
        />
      )}
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </section>
  );
}

/** Общий конструктор и проверка для групповой и персональной работы. */
function HomeworkWorkspace({ target, base }: { target: HomeworkTarget; base: string }) {
  const [view, setView] = useState<View>({ kind: "list" });
  if (view.kind === "edit") {
    return <Constructor key={view.id} id={view.id} target={target} base={base} onBack={() => setView({ kind: "list" })} onPublished={(id) => setView({ kind: "progress", id })} />;
  }
  if (view.kind === "progress") {
    return <ProgressView key={view.id} id={view.id} target={target} base={base} onBack={() => setView({ kind: "list" })} />;
  }
  return (
    <AssignmentList
      target={target}
      base={base}
      onEdit={(id) => setView({ kind: "edit", id })}
      onProgress={(id) => setView({ kind: "progress", id })}
      onCreated={(id) => setView({ kind: "edit", id })}
    />
  );
}

export function StudentHomework({ studentId, base }: { studentId: string; base: string }) {
  return <HomeworkWorkspace target={{ studentId, role: "teacher", archived: false }} base={base} />;
}

export default function GroupHomework({ group, base }: { group: Group; base: string }) {
  return <HomeworkWorkspace target={{ groupId: group.id, role: group.role, archived: group.archived }} base={base} />;
}
