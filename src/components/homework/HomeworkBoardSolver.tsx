import { useEffect, useMemo, useRef, useState } from "react";
import PhysicsBoardEmbed from "../PhysicsBoardEmbed.tsx";
import { publishedBoardTaskById } from "../../lib/bank/published.ts";
import {
  documentWithSolution,
  homeworkBoardParts,
  isStudentBoardDenied,
  loadHomeworkPreviewDocument,
  openHomeworkBoardSession,
  type HomeworkBoardSession,
} from "../../lib/homework/board-session.ts";
import { allRequiredFieldsFilled } from "../../lib/homework/guided-progress.ts";
import {
  applyHomeworkDraft,
  clearHomeworkDraft,
  readHomeworkDraft,
  solutionHasProgress,
  writeHomeworkDraft,
} from "../../lib/homework/local-draft.ts";
import {
  normalizeTaskSolutionData,
  taskSolutionCheckMessage,
  validateTaskSolution,
  type TaskSolutionData,
} from "../../scripts/physics/task-solution-model.ts";
import type { AssignmentItem } from "../../types/social.ts";
import { HomeworkSolutionForm } from "./HomeworkSolutionForm.tsx";
import { HomeworkStatementDock } from "./HomeworkStatementDock.tsx";

function useWideScreen() {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const apply = () => setWide(query.matches);
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return wide;
}

export function HomeworkBoardSolver({
  item,
  assignmentId,
  accepted,
  onSolveOnBoard,
  onConfirmed,
}: {
  item: AssignmentItem;
  assignmentId: string;
  accepted: boolean;
  onSolveOnBoard: () => void;
  onConfirmed: () => void;
}) {
  const wide = useWideScreen();
  const sessionRef = useRef<HomeworkBoardSession | null>(null);
  const documentRef = useRef<import("../../scripts/physics/scene-storage.ts").BoardDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState("");
  const [status, setStatus] = useState("");
  const [reveal, setReveal] = useState(false);
  const [boardId, setBoardId] = useState("");
  const [preview, setPreview] = useState(false);
  const [hasDiagram, setHasDiagram] = useState(false);
  const [frameId, setFrameId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState(item.title);
  const [statement, setStatement] = useState(item.statement);
  const [data, setData] = useState<TaskSolutionData | null>(null);
  const checking = useRef(false);
  const lastAuto = useRef("");

  useEffect(() => {
    let gone = false;
    setLoading(true);
    setProblem("");
    void (async () => {
      try {
        const session = await openHomeworkBoardSession({
          taskId: item.sourceId,
          assignmentId,
          itemId: item.id,
        });
        if (gone) return;
        sessionRef.current = session;
        documentRef.current = session.board.document;
        const parts = homeworkBoardParts(session.board.document);
        if (!parts.solution || !parts.template) throw new Error("У этой задачи ещё нет проверяемого решения");
        const bank = publishedBoardTaskById.get(item.sourceId);
        setPreview(false);
        setBoardId(session.board.id);
        setHasDiagram(Boolean(parts.frame));
        setFrameId(parts.frame?.id ?? "");
        setTemplateId(parts.template.id);
        setTitle(parts.card?.label || bank?.title || item.title);
        setStatement(parts.card?.text || bank?.statement || item.statement);
        const draft = accepted ? null : readHomeworkDraft(assignmentId, item.id);
        const solution = draft && !solutionHasProgress(parts.solution)
          ? applyHomeworkDraft(parts.solution, draft)
          : parts.solution;
        setData(solution);
        if (!accepted) writeHomeworkDraft(assignmentId, item.id, solution);
        if (draft && !solutionHasProgress(parts.solution)) {
          const nextDocument = documentWithSolution(session.board.document, parts.template.id, solution);
          documentRef.current = nextDocument;
          session.queue(nextDocument);
        }
      } catch (error) {
        if (gone) return;
        if (!isStudentBoardDenied(error)) {
          setProblem(error instanceof Error ? error.message : "Не удалось открыть задачу");
          return;
        }
        try {
          const document = await loadHomeworkPreviewDocument(item.sourceId);
          if (gone) return;
          const parts = homeworkBoardParts(document);
          if (!parts.solution || !parts.template) throw new Error("У этой задачи ещё нет проверяемого решения");
          const bank = publishedBoardTaskById.get(item.sourceId);
          documentRef.current = document;
          setPreview(true);
          setHasDiagram(Boolean(parts.frame));
          setTemplateId(parts.template.id);
          setTitle(parts.card?.label || bank?.title || item.title);
          setStatement(parts.card?.text || bank?.statement || item.statement);
          const draft = accepted ? null : readHomeworkDraft(assignmentId, item.id);
          const solution = draft ? applyHomeworkDraft(parts.solution, draft) : parts.solution;
          setData(solution);
          if (!accepted) writeHomeworkDraft(assignmentId, item.id, solution);
        } catch (previewError) {
          if (!gone) setProblem(previewError instanceof Error ? previewError.message : "Не удалось открыть задачу");
        }
      } finally {
        if (!gone) setLoading(false);
      }
    })();
    return () => { gone = true; };
  }, [accepted, assignmentId, item.id, item.sourceId, item.statement, item.title]);

  const persist = (next: TaskSolutionData) => {
    const session = sessionRef.current;
    const document = documentRef.current;
    setData(next);
    if (!accepted) writeHomeworkDraft(assignmentId, item.id, next);
    if (!session || !document || !templateId || preview) return;
    const nextDocument = documentWithSolution(document, templateId, next);
    documentRef.current = nextDocument;
    session.queue(nextDocument);
  };

  const runCheck = async (auto: boolean) => {
    const session = sessionRef.current;
    const current = data;
    if (!current || checking.current) return;
    if (!session || preview) {
      setReveal(true);
      const local = validateTaskSolution(current);
      setStatus(taskSolutionCheckMessage(current, local));
      return;
    }
    checking.current = true;
    setReveal(true);
    try {
      const document = documentRef.current;
      if (document) session.queue(documentWithSolution(document, templateId, current));
      const local = validateTaskSolution(current);
      if (!local.complete) {
        setStatus(taskSolutionCheckMessage(current, local));
        return;
      }
      const checked = await session.check();
      if (checked.complete) {
        clearHomeworkDraft(assignmentId, item.id);
        setStatus("Отлично, задача принята");
        onConfirmed();
      } else {
        setStatus(taskSolutionCheckMessage(current, local));
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : auto ? "Не удалось проверить решение" : "Не удалось проверить задачу");
    } finally {
      checking.current = false;
    }
  };

  const filled = data ? allRequiredFieldsFilled(data) : false;
  const signature = useMemo(() => (data ? JSON.stringify(data) : ""), [data]);

  useEffect(() => {
    if (!filled || accepted || !data || preview) return;
    if (lastAuto.current === signature) return;
    lastAuto.current = signature;
    void runCheck(true);
  }, [accepted, data, filled, preview, signature]);

  if (loading) {
    return (
      <p className="flex items-center gap-2" role="status">
        <span className="loading loading-spinner loading-sm" /> Открываем задачу…
      </p>
    );
  }
  if (problem || !data) {
    return <div className="alert alert-error" role="alert"><span>{problem || "Задача недоступна"}</span></div>;
  }

  return (
    <div className="homework-solver">
      <HomeworkStatementDock title={title} statement={statement} />
      {wide && !preview && (
        <button className="btn w-fit" type="button" onClick={onSolveOnBoard}>Решать на доске</button>
      )}
      {preview && hasDiagram && (
        <PhysicsBoardEmbed
          taskId={item.sourceId}
          frameId="solution"
          chrome="none"
          capabilities={["panZoom"]}
          height="18rem"
          title="Схема к решению"
        />
      )}
      {!preview && frameId && boardId && (
        <PhysicsBoardEmbed
          boardId={boardId}
          frameId={frameId}
          chrome="none"
          capabilities={["panZoom"]}
          height="18rem"
          title="Схема к решению"
        />
      )}
      <HomeworkSolutionForm
        data={normalizeTaskSolutionData(data)}
        reveal={reveal}
        locked={accepted}
        onChange={persist}
        onCheck={() => void runCheck(false)}
      />
      {status && (
        <div className={`alert ${status.startsWith("Отлично") ? "alert-success" : ""}`} role="status">
          <span>{status}</span>
        </div>
      )}
    </div>
  );
}
