import { OrbitLoader } from "../gamification/OrbitLoader.tsx";
import { useState } from "react";
import { formatTitle } from "../../data/itemCatalog.ts";
import { formatHomeworkDue, homeworkProgressLabel, homeworkStatusLabel } from "../../lib/groups/homework.ts";
import type { AssignmentItem } from "../../types/social.ts";
import { AuthGate } from "../gamification/AccountPanel.tsx";
import { useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

function itemHref(base: string, assignmentId: string, item: AssignmentItem): string | null {
  if (item.mode === "auto") {
    return `${base}homework/q/${encodeURIComponent(item.sourceId)}/?a=${encodeURIComponent(assignmentId)}&i=${encodeURIComponent(item.id)}`;
  }
  if (item.mode === "board_guided") return `${base}canvas/?task=${encodeURIComponent(item.sourceId)}`;
  return null;
}

function ItemCard({
  base, assignmentId, item, canSubmit, busy, onSubmit,
}: {
  base: string;
  assignmentId: string;
  item: AssignmentItem;
  canSubmit: boolean;
  busy: boolean;
  onSubmit: (itemId: string) => void;
}) {
  const href = itemHref(base, assignmentId, item);
  const status = item.status ?? "open";
  const format = item.formatId === "offline" ? "Офлайн" : item.mode === "board_guided" ? "Доска" : formatTitle(item.formatId as "choice" | "number" | "cloze" | "match" | "written");
  return (
    <li className="homework-solve-card">
      <div>
        <p className="friend-badges">
          <span className="social-chip">{format}</span>
          {item.required ? <span className="social-chip">Обязательный</span> : <span className="social-chip">Необязательный</span>}
          <span className={`social-chip${status === "confirmed" ? " is-good" : status === "returned" ? " is-them" : ""}`}>{homeworkProgressLabel(status)}</span>
        </p>
        <strong>{item.title}</strong>
        {item.statement && item.statement !== item.title && <p className="social-lead">{item.statement}</p>}
        {status === "returned" && item.reviewNote && (
          <p className="homework-return-note"><span>Что поправить</span>{item.reviewNote}</p>
        )}
      </div>
      <div className="member-actions">
        {href && status !== "confirmed" && <a className="primary-button" href={href}>{item.mode === "auto" ? "Решить" : "Открыть доску"}</a>}
        {item.mode !== "auto" && canSubmit && (status === "open" || status === "returned") && (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => onSubmit(item.id)}>
            {item.mode === "offline" ? "Отметить: сделал" : "Сдал"}
          </button>
        )}
      </div>
    </li>
  );
}

function HomeworkContent({ id, base }: { id: string; base: string }) {
  const { account, state } = useAccount();
  const api = account.client!;
  const loaded = useLoad(() => api.assignment(id), 15_000);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const assignment = loaded.data;
  const me = state.me;
  const needsNotify = me && (!me.notifyEnabled || me.notifyChannel !== "max");

  const submit = async (itemId: string) => {
    setBusy(true);
    setProblem("");
    try {
      await api.submitAssignmentItem(id, itemId);
      await loaded.reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось отметить пункт");
    } finally {
      setBusy(false);
    }
  };

  if (loaded.loading) return <p className="social-empty" role="status">Открываем работу…</p>;
  if (!assignment) return <p className="room-error" role="alert">{loaded.error || "Работа не найдена."}</p>;
  const canSubmit = assignment.status === "published";

  return (
    <>
      <p className="social-hint">{assignment.groupId
        ? <a href={`${base}groups/?g=${encodeURIComponent(assignment.groupId)}`}>← К группе</a>
        : <a href={`${base}homework/`}>← К моим домашним работам</a>}</p>
      <header className="social-head">
        <h1>{assignment.title}</h1>
        <p className="friend-badges">
          <span className="social-chip">{homeworkStatusLabel(assignment.status)}</span>
          <span className="social-chip">Срок: {formatHomeworkDue(assignment.dueAt)}</span>
          {assignment.myCompleted && <span className="social-chip is-good">Все обязательные пункты приняты</span>}
        </p>
      </header>
      {needsNotify && (
        <p className="social-hint">Чтобы пришло напоминание накануне срока, <a href={`${base}profile/`}>включите бота в профиле</a>.</p>
      )}
      {assignment.status === "draft" && <p className="social-lead">Это черновик: ученики его ещё не видят.</p>}
      <ul className="homework-solve-list">
        {assignment.items.map((item) => (
          <ItemCard key={item.id} base={base} assignmentId={assignment.id} item={item} canSubmit={canSubmit} busy={busy} onSubmit={(itemId) => void submit(itemId)} />
        ))}
      </ul>
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </>
  );
}

export function PersonalHomeworkList({ base }: { base: string }) {
  const { account } = useAccount();
  const loaded = useLoad(() => account.client!.myPersonalAssignments().then((result) => result.assignments), 30_000);
  return (
    <section className="social-card min-w-0" aria-label="Персональные домашние работы">
      <h2>Мои домашние работы</h2>
      <p className="social-lead">Задания, которые преподаватель назначил лично вам.</p>
      {loaded.loading && <div role="status"><OrbitLoader label="Загружаем работы…" /></div>}
      {loaded.error && <p className="text-error" role="alert">{loaded.error}</p>}
      {!loaded.loading && !loaded.error && !loaded.data?.length && <p className="social-empty">Персональных домашних работ пока нет.</p>}
      <ul className="list">
        {loaded.data?.map((work) => <li className="list-row min-w-0" key={work.id}>
          <div className="list-col-grow min-w-0">
            <a className="link [overflow-wrap:anywhere]" href={`${base}homework/?id=${encodeURIComponent(work.id)}`}>{work.title}</a>
            <p className="text-sm text-base-content/70">{homeworkStatusLabel(work.status)} · Срок: {formatHomeworkDue(work.dueAt)}</p>
            <p className="text-sm">{work.myCompleted ? "Все обязательные пункты приняты" : `Принято ${work.myConfirmedCount ?? 0} из ${work.myRequiredCount ?? 0}`}</p>
          </div>
        </li>)}
      </ul>
    </section>
  );
}

export default function HomeworkPage({ base }: { base: string }) {
  const id = new URLSearchParams(window.location.search).get("id")?.trim() ?? "";
  return (
    <div className="social-page">
      <AuthGate title="Войдите, чтобы открыть домашнюю работу">
        {id ? <HomeworkContent id={id} base={base} /> : (
          <>
            <header className="social-head"><h1>Домашняя работа</h1></header>
            <p><a className="btn btn-ghost" href={`${base}profile/`}>← К профилю</a></p>
            <PersonalHomeworkList base={base} />
          </>
        )}
      </AuthGate>
    </div>
  );
}
