import { useEffect, useMemo, useState } from "react";
import { homeworkBoardHref } from "../../data/boardTasks.ts";
import { questionById } from "../../lib/bank/published.ts";
import { loadPublishedQuestions } from "../../lib/tests/repository.ts";
import {
  formatHomeworkDue,
  homeworkAttemptContext,
  homeworkResumeAction,
  homeworkStatusLabel,
  nextHomeworkResumeIndex,
  parseHomeworkAttemptContext,
} from "../../lib/groups/homework.ts";
import type { AnswerEventDetail } from "../../types/gamification.ts";
import type { Assignment, AssignmentItem, AssignmentItemStatus } from "../../types/social.ts";
import { AuthGate } from "../gamification/AccountPanel.tsx";
import { OrbitLoader } from "../gamification/OrbitLoader.tsx";
import { HomeworkBoardOpen } from "./HomeworkBoardOpen.tsx";
import { HomeworkBoardSolver } from "./HomeworkBoardSolver.tsx";
import { useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";
import { IconCheck, IconChevronLeft, IconChevronRight, IconPlay } from "../tasks/icons.tsx";
import { QuestionRunner } from "../tasks/QuestionRunner.tsx";
import { TaskListRow } from "../tasks/TaskListRow.tsx";

function readItemParam() {
  return new URLSearchParams(window.location.search).get("item")?.trim() ?? "";
}

function writeItemParam(itemId: string | null) {
  const url = new URL(window.location.href);
  if (itemId) url.searchParams.set("item", itemId);
  else url.searchParams.delete("item");
  window.history.replaceState(null, "", url);
}

function mergeItemStatus(items: AssignmentItem[], local: Record<string, AssignmentItemStatus>): AssignmentItem[] {
  return items.map((item) => ({ ...item, status: local[item.id] ?? item.status }));
}

function HomeworkStep({
  assignment,
  items,
  index,
  base,
  canSubmit,
  busy,
  problem,
  bankReady,
  onExit,
  onMove,
  onSubmit,
  onSolve,
  onConfirmed,
}: {
  assignment: Assignment;
  items: AssignmentItem[];
  index: number;
  base: string;
  canSubmit: boolean;
  busy: boolean;
  problem: string;
  bankReady: boolean;
  onExit: () => void;
  onMove: (delta: number) => void;
  onSubmit: (itemId: string) => void;
  onSolve: (item: AssignmentItem) => void;
  onConfirmed: (itemId: string) => void;
}) {
  const item = items[index];
  const status = item.status ?? "open";
  const question = item.mode === "auto" ? questionById.get(item.sourceId) : undefined;
  const waiting = status === "submitted";
  const accepted = status === "confirmed";
  const showSubmit = canSubmit && item.mode === "offline" && (status === "open" || status === "returned");

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost btn-sm" type="button" onClick={onExit}>К списку</button>
        <p className="min-w-0 flex-1 text-sm opacity-70">{assignment.title}</p>
        <p className="font-mono text-sm tabular-nums opacity-70">{index + 1} / {items.length}</p>
      </div>

      {status === "returned" && item.reviewNote && (
        <div className="alert alert-warning" role="status">
          <span><strong className="font-medium">Что поправить. </strong>{item.reviewNote}</span>
        </div>
      )}
      {waiting && <p className="text-sm opacity-70">Ждёт проверки преподавателя.</p>}
      {accepted && <p className="text-sm text-success">Принято</p>}

      {item.mode === "auto" && !bankReady && (
        <p className="flex items-center gap-2" role="status">
          <span className="loading loading-spinner loading-sm" /> Загружаем задание…
        </p>
      )}
      {item.mode === "auto" && bankReady && question && (
        <QuestionRunner
          key={item.id}
          question={question}
          trainerId={`homework-${item.id}`}
          context={homeworkAttemptContext(assignment.id, item.id)}
          base={base}
          mode="hosted"
        />
      )}
      {item.mode === "auto" && bankReady && !question && (
        <div className="alert" role="alert"><span>Это задание сейчас недоступно: его нет в опубликованном банке.</span></div>
      )}

      {item.mode === "board_guided" && (
        <HomeworkBoardSolver
          item={item}
          assignmentId={assignment.id}
          accepted={accepted}
          onSolveOnBoard={() => onSolve(item)}
          onConfirmed={() => onConfirmed(item.id)}
        />
      )}

      {item.mode === "offline" && (
        <div className="grid gap-4">
          <h2 className="text-xl leading-snug">{item.title}</h2>
          {item.statement && item.statement !== item.title && (
            <p className="whitespace-pre-wrap text-base leading-relaxed">{item.statement}</p>
          )}
          {showSubmit && (
            <button className="btn w-fit" type="button" disabled={busy} onClick={() => onSubmit(item.id)}>
              Сделал
            </button>
          )}
        </div>
      )}

      {problem && <div className="alert alert-error" role="alert"><span>{problem}</span></div>}

      <nav className="flex items-center justify-between gap-2">
        <button className="btn shrink-0" type="button" disabled={index === 0} onClick={() => onMove(-1)}>
          <IconChevronLeft className="size-5" /> Назад
        </button>
        <button className="btn shrink-0" type="button" disabled={index >= items.length - 1} onClick={() => onMove(1)}>
          Дальше <IconChevronRight className="size-5" />
        </button>
      </nav>
    </div>
  );
}

function HomeworkContent({ id, base }: { id: string; base: string }) {
  const { account, state } = useAccount();
  const api = account.client!;
  const loaded = useLoad(() => api.assignment(id), 15_000);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [solving, setSolving] = useState<AssignmentItem | null>(null);
  const [localStatus, setLocalStatus] = useState<Record<string, AssignmentItemStatus>>({});
  const [stepId, setStepId] = useState(() => readItemParam());
  const [bankReady, setBankReady] = useState(false);
  const assignment = loaded.data;
  const me = state.me;
  const needsNotify = me && (!me.notifyEnabled || me.notifyChannel !== "max");
  const items = useMemo(
    () => (assignment ? mergeItemStatus(assignment.items, localStatus) : []),
    [assignment, localStatus],
  );
  const stepIndex = stepId ? items.findIndex((item) => item.id === stepId) : -1;
  const action = homeworkResumeAction(items);
  const required = items.filter((item) => item.required);
  const confirmedCount = (required.length ? required : items).filter((item) => (item.status ?? "open") === "confirmed").length;
  const requiredCount = required.length || items.length;
  const canSubmit = assignment?.status === "published";

  const openStep = (itemId: string) => {
    setStepId(itemId);
    writeItemParam(itemId);
    setProblem("");
  };

  const exitStep = () => {
    setStepId("");
    writeItemParam(null);
    void loaded.reload();
  };

  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void loaded.reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [loaded]);

  useEffect(() => {
    let gone = false;
    void loadPublishedQuestions(base, api).finally(() => {
      if (!gone) setBankReady(true);
    });
    return () => { gone = true; };
  }, [api, base]);

  useEffect(() => {
    const onAnswer = (event: Event) => {
      const detail = (event as CustomEvent<AnswerEventDetail>).detail;
      if (!detail?.correct) return;
      const parsed = parseHomeworkAttemptContext(detail.context);
      if (!parsed || parsed.assignmentId !== id) return;
      setLocalStatus((prev) => (prev[parsed.itemId] === "confirmed" ? prev : { ...prev, [parsed.itemId]: "confirmed" }));
    };
    window.addEventListener("physics:answer", onAnswer);
    return () => window.removeEventListener("physics:answer", onAnswer);
  }, [id]);

  const submit = async (itemId: string) => {
    setBusy(true);
    setProblem("");
    try {
      await api.submitAssignmentItem(id, itemId);
      setLocalStatus((prev) => ({ ...prev, [itemId]: "submitted" }));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось отметить пункт");
    } finally {
      setBusy(false);
    }
  };

  if (loaded.loading && !assignment) {
    return (
      <p className="flex items-center gap-2" role="status">
        <span className="loading loading-spinner loading-sm" /> Открываем работу…
      </p>
    );
  }
  if (!assignment) return <div className="alert alert-error" role="alert"><span>{loaded.error || "Работа не найдена."}</span></div>;

  if (solving) {
    return (
      <HomeworkBoardOpen
        taskId={solving.sourceId}
        assignmentId={assignment.id}
        itemId={solving.id}
        canvasHref={`${base}${homeworkBoardHref(solving.sourceId, assignment.id, solving.id)}`}
        userId={me?.id ?? null}
        onCancel={(message) => {
          setSolving(null);
          setProblem(message);
        }}
      />
    );
  }

  if (stepIndex >= 0) {
    return (
      <HomeworkStep
        assignment={assignment}
        items={items}
        index={stepIndex}
        base={base}
        canSubmit={canSubmit}
        busy={busy}
        problem={problem}
        bankReady={bankReady}
        onExit={exitStep}
        onMove={(delta) => {
          const next = items[stepIndex + delta];
          if (next) openStep(next.id);
        }}
        onSubmit={(itemId) => void submit(itemId)}
        onSolve={(item) => {
          setProblem("");
          setSolving(item);
        }}
        onConfirmed={(itemId) => {
          setLocalStatus((prev) => (prev[itemId] === "confirmed" ? prev : { ...prev, [itemId]: "confirmed" }));
        }}
      />
    );
  }

  const resumeIndex = nextHomeworkResumeIndex(items);

  return (
    <div className="grid gap-4">
      <p>
        {assignment.groupId
          ? <a className="link" href={`${base}groups/?g=${encodeURIComponent(assignment.groupId)}`}>← К группе</a>
          : <a className="link" href={`${base}homework/`}>← К моим домашним работам</a>}
      </p>
      <header className="grid gap-2">
        <h1 className="text-3xl leading-tight">{assignment.title}</h1>
        <p className="text-sm opacity-70">
          {homeworkStatusLabel(assignment.status)} · Срок: {formatHomeworkDue(assignment.dueAt)}
        </p>
        <p className="text-sm">
          {requiredCount
            ? assignment.myCompleted || confirmedCount >= requiredCount
              ? "Все обязательные пункты приняты"
              : `Принято ${confirmedCount} из ${requiredCount}`
            : "Заданий пока нет"}
        </p>
        {requiredCount > 0 && (
          <progress className="progress" value={confirmedCount} max={requiredCount} aria-label="Прогресс домашней работы" />
        )}
      </header>
      {needsNotify && (
        <p className="text-sm opacity-70">Чтобы пришло напоминание накануне срока, <a className="link" href={`${base}profile/`}>включите бота в профиле</a>.</p>
      )}
      {assignment.status === "draft" && (
        <div className="alert" role="status"><span>Это черновик: ученики его ещё не видят.</span></div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg">Задания</h2>
        {action && resumeIndex !== null && (
          <button className="btn btn-primary" type="button" onClick={() => openStep(items[resumeIndex].id)}>
            {action === "continue" ? "Продолжить" : "Начать"}
          </button>
        )}
      </div>

      {items.length > 0 ? (
        <ul className="list task-list rounded-box border border-base-content/15 bg-base-200">
          {items.map((item) => {
            const status = item.status ?? "open";
            const statement = item.statement && item.statement !== item.title ? item.statement : undefined;
            return (
              <TaskListRow
                key={item.id}
                title={item.title}
                statement={statement}
                onOpen={() => openStep(item.id)}
                leading={
                  <span
                    className={`mt-1 text-success ${status === "confirmed" ? "" : "invisible"}`}
                    aria-hidden={status !== "confirmed"}
                    aria-label={status === "confirmed" ? "Принято" : undefined}
                  >
                    <IconCheck className="size-6" />
                  </span>
                }
                extra={status === "returned" && item.reviewNote ? (
                  <p className="text-sm text-warning">Что поправить: {item.reviewNote}</p>
                ) : undefined}
                trailing={
                  <button
                    className="btn btn-ghost btn-square btn-sm"
                    type="button"
                    aria-label="Решить это задание"
                    onClick={() => openStep(item.id)}
                  >
                    <IconPlay className="size-5" />
                  </button>
                }
              />
            );
          })}
        </ul>
      ) : (
        <p className="opacity-70">В этой работе пока нет заданий.</p>
      )}
      {problem && <div className="alert alert-error" role="alert"><span>{problem}</span></div>}
    </div>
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
