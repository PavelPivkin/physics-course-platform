import type {
  QuestionItem,
  QuestionResponse,
  QuestionResult,
  QuestionVisual,
  SessionItem,
  TestDefinition,
  TestSession,
} from "../../types/assessment.ts";
import { gradeQuestion, optionIdOf, optionIndexOf, type GradeOutcome } from "./grading.ts";
import { buildFixedSession, buildTestSession, newSeed } from "./session.ts";

/**
 * Универсальный раннер вопросов в браузере. Показывает вопрос любой стандартной механики
 * (single, multi, number, cloze), собирает результат в общий `QuestionResult` и отправляет его
 * событием `physics:answer`. Особые механики подключаются через `window.physicsMechanics`.
 */

export interface RunnerConfig {
  trainerId: string;
  context: string;
  base: string;
  nodeId?: string;
  passRatio?: number;
  /** Тест с ядром и пулами: сессия собирается по seed. */
  test?: TestDefinition;
  /** Кандидаты для пулов теста. */
  bank?: QuestionItem[];
  /** Фиксированный набор вопросов (узел карты). */
  questions?: QuestionItem[];
}

export type MechanicDone = (result: { response: QuestionResponse; score: number; maxScore: number; correct: boolean }) => void;
export type Mechanic = (container: HTMLElement, question: QuestionItem, done: MechanicDone) => void;

declare global {
  interface Window {
    physicsMechanics?: Record<string, Mechanic>;
  }
}

const visualMarkup = (kind?: QuestionVisual) => {
  if (kind === "vectors") return `<svg viewBox="0 0 520 150" role="img" aria-label="Два противоположных вектора"><defs><marker id="arrow-o" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="currentColor"/></marker></defs><line x1="255" y1="58" x2="445" y2="58" class="accent-line" marker-end="url(#arrow-o)"/><line x1="255" y1="98" x2="65" y2="98" class="blue-line" marker-end="url(#arrow-o)"/><text x="352" y="43">5 Н</text><text x="145" y="128">9 Н</text></svg>`;
  if (kind === "thermal-bars") return `<svg viewBox="0 0 520 230" role="img" aria-label="Столбчатая диаграмма количества теплоты"><line x1="55" y1="190" x2="485" y2="190"/><line x1="55" y1="25" x2="55" y2="190"/><g class="bars"><rect x="95" y="126" width="55" height="64"/><rect x="195" y="62" width="55" height="128"/><rect x="295" y="94" width="55" height="96"/><rect x="395" y="30" width="55" height="160"/></g><g class="axis-labels"><text x="112" y="216">1</text><text x="212" y="216">2</text><text x="312" y="216">3</text><text x="412" y="216">4</text><text x="65" y="42">Q</text></g></svg>`;
  if (kind === "heating-graph") return `<svg viewBox="0 0 520 230" role="img" aria-label="График нагревания"><line x1="55" y1="190" x2="485" y2="190"/><line x1="55" y1="25" x2="55" y2="190"/><polyline points="65,175 205,95 360,95 465,38" class="graph-line"/><circle cx="205" cy="95" r="5"/><circle cx="360" cy="95" r="5"/><g class="axis-labels"><text x="466" y="216">t</text><text x="67" y="42">T</text><text x="250" y="82">плато</text></g></svg>`;
  if (kind === "friction") return `<svg viewBox="0 0 520 190" role="img" aria-label="Брусок и силы"><defs><marker id="arrow-f" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="currentColor"/></marker></defs><line x1="35" y1="150" x2="485" y2="150"/><rect x="200" y="85" width="120" height="65"/><line x1="260" y1="72" x2="425" y2="72" class="accent-line" marker-end="url(#arrow-f)"/><line x1="260" y1="118" x2="105" y2="118" class="blue-line" marker-end="url(#arrow-f)"/><text x="350" y="58">v</text><text x="125" y="108">Fтр</text></svg>`;
  return "";
};

const pad = (value: number) => String(value).padStart(2, "0");

/** Человекочитаемый верный ответ для разбора ошибки. */
export function correctAnswerText(question: QuestionItem): string {
  switch (question.kind) {
    case "single":
      return question.options[question.answer] ?? "";
    case "multi":
      return question.answers.map((index) => question.options[index]).join("; ");
    case "number":
      return `${String(question.value).replace(".", ",")}${question.unit ? ` ${question.unit}` : ""}`;
    case "cloze": {
      const labels = new Map(question.terms.map((term) => [term.id, term.label]));
      return question.blanks.map((blank) => labels.get(blank.correct) ?? blank.correct).join("; ");
    }
    case "match": {
      const labels = new Map(question.right.map((item) => [item.id, item.label]));
      return question.left.map((item) => `${item.label} — ${labels.get(question.answers[item.id]) ?? question.answers[item.id]}`).join("; ");
    }
    default:
      return "";
  }
}

interface Controller {
  collect: () => QuestionResponse | undefined;
  reveal: (response: QuestionResponse, grade: GradeOutcome) => void;
  disable: () => void;
}

export function mountRunner(root: HTMLElement, config: RunnerConfig) {
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector);
  const prompt = $("[data-prompt]");
  const skill = $("[data-skill]");
  const number = $("[data-question-number]");
  const answerArea = $("[data-answer-area]");
  const progressBar = $("[data-progress-bar]");
  const progressFill = $("[data-progress]");
  const dialog = $<HTMLDialogElement>("[data-help-dialog]");
  const helpLabel = $("[data-help-label]");
  const checkSlot = $("[data-check-slot]");
  const explanation = $("[data-explanation]");
  const correctLine = $("[data-correct-answer]");
  const feedbackTheory = $<HTMLAnchorElement>("[data-feedback-theory]");
  const formula = $("[data-formula]");
  const visual = $("[data-visual]");
  const visualNeed = $("[data-visual-need]");
  const shell = $(".question-shell");
  const finish = $("[data-finish]");
  const helpButton = $<HTMLButtonElement>("[data-help]");
  const skipButton = $<HTMLButtonElement>("[data-skip]");
  const timerNode = $("[data-timer]");
  const nextButton = $<HTMLButtonElement>("[data-next]");
  const finalMessage = $("[data-final-message]");
  const finalSkills = $("[data-final-skills]");
  const finalScore = $("[data-final-score]");
  const finalTotal = $("[data-final-total]");
  const finalTheory = $<HTMLAnchorElement>("[data-final-theory]");

  let session: TestSession;
  let index = 0;
  let score = 0;
  let locked = false;
  let hintsUsed = 0;
  let hintOpened = false;
  let answered: GradeOutcome | null = null;
  let controller: Controller | null = null;
  let timerId: number | undefined;
  let activeMs = 0;
  let resumedAt: number | null = null;
  const attempts: Record<string, number> = {};
  const results: Record<string, { correct: number; total: number }> = {};

  const resume = () => { if (resumedAt === null) resumedAt = performance.now(); };
  const pause = () => {
    if (resumedAt !== null) {
      activeMs += performance.now() - resumedAt;
      resumedAt = null;
    }
  };
  const elapsed = () => activeMs + (resumedAt !== null ? performance.now() - resumedAt : 0);
  const onVisibility = () => {
    if (document.hidden) pause();
    else if (!locked && shell && !shell.hidden) resume();
  };
  document.addEventListener("visibilitychange", onVisibility);

  const startSession = () => {
    const seed = newSeed();
    if (config.test) session = buildTestSession(config.test, config.bank ?? [], seed);
    else session = buildFixedSession(config.trainerId, config.questions ?? [], seed);
    index = 0;
    score = 0;
    Object.keys(results).forEach((key) => delete results[key]);
    setProgress(0);
    if (finalTotal) finalTotal.textContent = String(session.items.length);
  };

  const theoryHref = (question: QuestionItem) => {
    const ref = question.theoryRef;
    if (!ref) return "";
    return `${config.base}learn/${ref.topicSlug}/${ref.sectionId ? `#${ref.sectionId}` : ""}`;
  };

  const setProgress = (done: number) => {
    const total = session?.items.length ?? 0;
    const ratio = total ? Math.min(1, done / total) : 0;
    if (progressFill) progressFill.style.width = `${Math.round(ratio * 100)}%`;
    progressBar?.setAttribute("aria-valuenow", String(done));
    if (total) progressBar?.setAttribute("aria-valuemax", String(total));
  };

  const currentItem = (): SessionItem => session.items[index];

  /* ---------- Механики ---------- */

  const makeCheckButton = () => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "primary-button answer-check";
    button.innerHTML = "Проверить <span>✓</span>";
    return button;
  };

  const buildSingle = (question: Extract<QuestionItem, { kind: "single" }>): Controller => {
    const buttons: HTMLButtonElement[] = [];
    const wrapper = document.createElement("div");
    wrapper.className = "question-options";
    question.options.forEach((label, optionIndex) => {
      const button = document.createElement("button");
      button.type = "button";
      const letter = document.createElement("span");
      letter.textContent = String.fromCharCode(1040 + optionIndex);
      button.append(letter, document.createTextNode(label));
      button.addEventListener("click", () => submit(optionIdOf(optionIndex)));
      buttons.push(button);
      wrapper.append(button);
    });
    answerArea?.append(wrapper);
    return {
      collect: () => undefined,
      disable: () => buttons.forEach((button) => (button.disabled = true)),
      reveal: (response) => {
        const chosen = optionIndexOf(response, question.options.length);
        buttons.forEach((button, optionIndex) => {
          if (optionIndex === question.answer) button.classList.add("correct");
          else if (optionIndex === chosen) button.classList.add("wrong");
        });
      },
    };
  };

  const buildMulti = (question: Extract<QuestionItem, { kind: "multi" }>): Controller => {
    const selected = new Set<number>();
    const buttons: HTMLButtonElement[] = [];
    const wrapper = document.createElement("div");
    wrapper.className = "question-options question-options-multi";
    const note = document.createElement("p");
    note.className = "answer-note";
    note.textContent = "Отметьте все верные варианты";
    question.options.forEach((label, optionIndex) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", "false");
      const mark = document.createElement("span");
      mark.textContent = "☐";
      button.append(mark, document.createTextNode(label));
      button.addEventListener("click", () => {
        if (locked) return;
        if (selected.has(optionIndex)) selected.delete(optionIndex); else selected.add(optionIndex);
        button.setAttribute("aria-pressed", String(selected.has(optionIndex)));
        mark.textContent = selected.has(optionIndex) ? "☑" : "☐";
        button.classList.toggle("is-selected", selected.has(optionIndex));
        check.disabled = selected.size === 0;
      });
      buttons.push(button);
      wrapper.append(button);
    });
    const check = makeCheckButton();
    check.disabled = true;
    check.addEventListener("click", () => submit(collect()!));
    const collect = () => (selected.size ? [...selected].sort((a, b) => a - b).map(optionIdOf) : undefined);
    answerArea?.append(note, wrapper);
    checkSlot?.append(check);
    return {
      collect,
      disable: () => { buttons.forEach((button) => (button.disabled = true)); check.disabled = true; },
      reveal: () => {
        buttons.forEach((button, optionIndex) => {
          if (question.answers.includes(optionIndex)) button.classList.add("correct");
          else if (selected.has(optionIndex)) button.classList.add("wrong");
        });
      },
    };
  };

  const buildNumber = (question: Extract<QuestionItem, { kind: "number" }>): Controller => {
    const wrapper = document.createElement("div");
    wrapper.className = "number-answer";
    const field = document.createElement("div");
    field.className = "number-field";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Ответ");
    input.placeholder = "Ваш ответ";
    field.append(input);
    if (question.unit) {
      const unit = document.createElement("span");
      unit.textContent = question.unit;
      field.append(unit);
    }
    const note = document.createElement("p");
    note.className = "answer-note";
    note.textContent = question.format ?? "Запишите число; дробную часть можно отделить запятой";
    const check = makeCheckButton();
    check.disabled = true;
    const collect = () => (input.value.trim() ? input.value.trim() : undefined);
    input.addEventListener("input", () => { check.disabled = !collect(); });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && collect()) submit(collect()!);
    });
    check.addEventListener("click", () => submit(collect()!));
    wrapper.append(field, note);
    answerArea?.append(wrapper);
    checkSlot?.append(check);
    window.setTimeout(() => input.focus({ preventScroll: true }), 0);
    return {
      collect,
      disable: () => { input.disabled = true; check.disabled = true; },
      reveal: (_response, grade) => field.classList.add(grade.correct ? "correct" : "wrong"),
    };
  };

  const buildCloze = (question: Extract<QuestionItem, { kind: "cloze" }>): Controller => {
    const labels = new Map(question.terms.map((term) => [term.id, term.label]));
    const selects = new Map<string, HTMLSelectElement>();
    const text = document.createElement("p");
    text.className = "cloze-text";
    const check = makeCheckButton();
    check.disabled = true;
    const collect = () => {
      const response: Record<string, string> = {};
      for (const blank of question.blanks) {
        const value = selects.get(blank.id)?.value;
        if (!value) return undefined;
        response[blank.id] = value;
      }
      return response;
    };
    for (const part of question.parts) {
      if (typeof part === "string") {
        text.append(document.createTextNode(part));
        continue;
      }
      const blank = question.blanks.find((item) => item.id === part.blank);
      if (!blank) continue;
      const select = document.createElement("select");
      select.className = "cloze-select";
      select.setAttribute("aria-label", "Пропущенный термин");
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "выберите…";
      select.append(placeholder);
      for (const termId of blank.choices ?? question.terms.map((term) => term.id)) {
        const option = document.createElement("option");
        option.value = termId;
        option.textContent = labels.get(termId) ?? termId;
        select.append(option);
      }
      select.addEventListener("change", () => { check.disabled = !collect(); });
      selects.set(blank.id, select);
      text.append(select);
    }
    check.addEventListener("click", () => submit(collect()!));
    answerArea?.append(text);
    checkSlot?.append(check);
    return {
      collect,
      disable: () => { selects.forEach((select) => (select.disabled = true)); check.disabled = true; },
      reveal: (response) => {
        const given = response && typeof response === "object" && !Array.isArray(response) ? response : {};
        for (const blank of question.blanks) {
          selects.get(blank.id)?.classList.add(given[blank.id] === blank.correct ? "correct" : "wrong");
        }
      },
    };
  };

  const buildMatch = (question: Extract<QuestionItem, { kind: "match" }>): Controller => {
    const selects = new Map<string, HTMLSelectElement>();
    const list = document.createElement("div");
    list.className = "match-list";
    const check = makeCheckButton();
    check.disabled = true;
    const collect = () => {
      const response: Record<string, string> = {};
      for (const item of question.left) {
        const value = selects.get(item.id)?.value;
        if (!value) return undefined;
        response[item.id] = value;
      }
      return response;
    };
    for (const item of question.left) {
      const row = document.createElement("label");
      row.className = "match-row";
      const caption = document.createElement("span");
      caption.textContent = item.label;
      const select = document.createElement("select");
      select.className = "cloze-select";
      select.setAttribute("aria-label", item.label);
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "выберите…";
      select.append(placeholder);
      for (const option of question.right) {
        const node = document.createElement("option");
        node.value = option.id;
        node.textContent = option.label;
        select.append(node);
      }
      select.addEventListener("change", () => { check.disabled = !collect(); });
      selects.set(item.id, select);
      row.append(caption, select);
      list.append(row);
    }
    check.addEventListener("click", () => submit(collect()!));
    answerArea?.append(list);
    checkSlot?.append(check);
    return {
      collect,
      disable: () => { selects.forEach((select) => (select.disabled = true)); check.disabled = true; },
      reveal: (response) => {
        const given = response && typeof response === "object" && !Array.isArray(response) ? response : {};
        for (const item of question.left) {
          selects.get(item.id)?.classList.add(given[item.id] === question.answers[item.id] ? "correct" : "wrong");
        }
      },
    };
  };

  const buildCustom = (question: Extract<QuestionItem, { kind: "custom" }>): Controller => {
    const container = document.createElement("div");
    container.className = "custom-mechanic";
    answerArea?.append(container);
    const mechanic = window.physicsMechanics?.[question.mechanicId];
    if (!mechanic) {
      container.textContent = "Это задание пока недоступно. Его можно пропустить.";
    } else {
      mechanic(container, question, (result) => submit(result.response, result));
    }
    return { collect: () => undefined, disable: () => undefined, reveal: () => undefined };
  };

  const buildController = (question: QuestionItem): Controller => {
    switch (question.kind) {
      case "single": return buildSingle(question);
      case "multi": return buildMulti(question);
      case "number": return buildNumber(question);
      case "cloze": return buildCloze(question);
      case "match": return buildMatch(question);
      default: return buildCustom(question);
    }
  };

  /* ---------- Ход вопроса ---------- */

  const stopTimer = () => {
    if (timerId !== undefined) window.clearInterval(timerId);
    timerId = undefined;
  };

  const formatRemaining = (ms: number) => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
  };

  const startTimer = (limitSec?: number) => {
    stopTimer();
    if (!timerNode) return;
    if (!limitSec) {
      timerNode.hidden = true;
      return;
    }
    timerNode.hidden = false;
    const tick = () => {
      const left = limitSec * 1000 - elapsed();
      timerNode.textContent = formatRemaining(left);
      timerNode.classList.toggle("is-low", left <= 10_000);
      if (left <= 0) submit(null, undefined, { timedOut: true });
    };
    tick();
    timerId = window.setInterval(tick, 250);
  };

  const render = () => {
    const item = currentItem();
    if (!item) return;
    const question = item.question;
    locked = false;
    hintsUsed = 0;
    hintOpened = false;
    answered = null;
    if (dialog?.open) dialog.close();
    setProgress(index);
    activeMs = 0;
    resumedAt = null;
    if (!document.hidden) resume();
    if (prompt) prompt.textContent = question.prompt;
    if (skill) skill.textContent = question.skill;
    if (number) number.textContent = `${pad(index + 1)} / ${pad(session.items.length)}`;
    if (formula) {
      formula.textContent = question.formula ?? "";
      formula.hidden = !question.formula;
    }
    if (visual) {
      visual.innerHTML = visualMarkup(question.visual);
      visual.hidden = !question.visual;
    }
    if (visualNeed) {
      visualNeed.hidden = !question.needsVisual;
      visualNeed.textContent = question.needsVisual === "graph" ? "Нужен график" : question.needsVisual === "illustration" ? "Нужна иллюстрация" : "";
    }
    if (helpButton) {
      helpButton.hidden = !question.hint;
      helpButton.classList.remove("is-attention");
      helpButton.setAttribute("aria-label", "Показать подсказку");
      helpButton.title = "Показать подсказку";
    }
    if (skipButton) skipButton.disabled = false;
    if (checkSlot) {
      checkSlot.innerHTML = "";
      checkSlot.hidden = false;
    }
    if (nextButton) nextButton.hidden = true;
    if (answerArea) answerArea.innerHTML = "";
    if (nextButton) nextButton.innerHTML = `${index + 1 >= session.items.length ? "Завершить" : "Следующий вопрос"} <span>→</span>`;
    controller = buildController(question);
    startTimer(question.timeLimitSec);
  };

  const submit = (
    response: QuestionResponse,
    custom?: { score: number; maxScore: number; correct: boolean },
    flags: { timedOut?: boolean; skipped?: boolean } = {},
  ) => {
    if (locked) return;
    locked = true;
    stopTimer();
    pause();
    const item = currentItem();
    const question = item.question;
    const timedOut = Boolean(flags.timedOut);
    const skipped = Boolean(flags.skipped);
    const blank = gradeQuestion(question, null);
    let grade: GradeOutcome = { correct: false, score: 0, maxScore: blank?.maxScore ?? 1 };
    if (!timedOut && !skipped) grade = custom ?? gradeQuestion(question, response) ?? grade;
    attempts[question.id] = (attempts[question.id] ?? 0) + 1;

    const result: QuestionResult = {
      response: timedOut || skipped ? null : response,
      score: grade.score,
      maxScore: grade.maxScore,
      correct: grade.correct,
      durationMs: Math.round(elapsed()),
      hintsUsed,
      timedOut,
      skipped,
      attemptNo: attempts[question.id],
      instanceId: item.instanceId,
      seed: session.seed,
    };

    results[question.skill] ??= { correct: 0, total: 0 };
    results[question.skill].total += 1;
    if (grade.correct) {
      score += 1;
      results[question.skill].correct += 1;
    }

    controller?.reveal(response, grade);
    controller?.disable();
    if (skipButton) skipButton.disabled = true;
    if (checkSlot) checkSlot.hidden = true;
    if (nextButton) nextButton.hidden = false;
    answered = grade;
    setProgress(index + 1);

    window.dispatchEvent(new CustomEvent("physics:answer", {
      detail: {
        source: config.trainerId,
        questionId: question.id,
        skill: question.skill,
        correct: grade.correct,
        revision: question.revision,
        instanceId: item.instanceId,
        seed: session.seed,
        sessionId: session.sessionId,
        context: config.context,
        response: result.response,
        score: result.score,
        maxScore: result.maxScore,
        hintsUsed,
        timedOut,
        skipped,
        durationMs: result.durationMs,
        timeLimitSec: question.timeLimitSec,
        attemptNo: result.attemptNo,
      },
    }));

    // Верность видна по цвету ответа; разбор показываем только по кнопке «?».
    if (helpButton) {
      helpButton.hidden = false;
      helpButton.classList.toggle("is-attention", !grade.correct);
      helpButton.setAttribute("aria-label", "Показать разбор");
      helpButton.title = "Показать разбор";
    }
  };

  const openHelp = () => {
    if (!dialog) return;
    const item = currentItem();
    if (!item) return;
    const question = item.question;
    const href = theoryHref(question);
    if (answered) {
      if (helpLabel) helpLabel.textContent = "Разбор";
      if (explanation) explanation.textContent = question.explanation;
      const text = answered.correct ? "" : correctAnswerText(question);
      if (correctLine) {
        correctLine.hidden = !text;
        correctLine.textContent = text ? `Верный ответ: ${text}` : "";
      }
      if (feedbackTheory) {
        feedbackTheory.hidden = answered.correct || !href;
        if (href) feedbackTheory.href = href;
      }
    } else {
      if (!question.hint) return;
      if (helpLabel) helpLabel.textContent = "Подсказка";
      if (explanation) explanation.textContent = question.hint;
      if (correctLine) correctLine.hidden = true;
      if (feedbackTheory) feedbackTheory.hidden = true;
      if (!hintOpened) {
        hintOpened = true;
        hintsUsed += 1;
      }
    }
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  };

  const complete = () => {
    stopTimer();
    if (dialog?.open) dialog.close();
    setProgress(session.items.length);
    if (shell) shell.hidden = true;
    if (finish) finish.hidden = false;
    if (finalScore) finalScore.textContent = String(score);
    const detail: { source: string; correct: number; total: number; nodeId?: string; passed?: boolean; nodeCompleted?: boolean } = {
      source: config.trainerId, correct: score, total: session.items.length, nodeId: config.nodeId,
    };
    window.dispatchEvent(new CustomEvent("physics:round-complete", { detail }));
    if (finalMessage) {
      const ratio = session.items.length ? score / session.items.length : 0;
      if (config.nodeId) {
        finalMessage.textContent = detail.passed
          ? (detail.nodeCompleted ? "Узел пройден! Награда начислена, дорога на карте открыта." : "Зачёт сдан. Узел уже пройден — импульс за повтор начислен.")
          : "Для зачёта нужно набрать не меньше 70%. Разбери ошибки и попробуй ещё раз.";
      } else if (score === session.items.length) {
        finalMessage.textContent = "Все модели распознаны без ошибок.";
      } else if (config.passRatio !== undefined && ratio >= config.passRatio) {
        finalMessage.textContent = "Тест пройден. Вернись к навыкам ниже 100% и запусти новый вариант: часть вопросов изменится.";
      } else {
        finalMessage.textContent = "Повтори навыки с результатом ниже 100% и запусти новый вариант.";
      }
    }
    if (finalSkills) {
      finalSkills.innerHTML = "";
      for (const [name, value] of Object.entries(results)) {
        const row = document.createElement("p");
        const label = document.createElement("span");
        label.textContent = name;
        const count = document.createElement("strong");
        count.textContent = `${value.correct}/${value.total}`;
        row.append(label, count);
        finalSkills.append(row);
      }
    }
    if (finalTheory) {
      const first = session.items.find((item) => item.question.theoryRef)?.question;
      const href = first ? theoryHref(first) : "";
      finalTheory.hidden = !href;
      if (href) finalTheory.href = href.split("#")[0];
    }
  };

  helpButton?.addEventListener("click", openHelp);
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  skipButton?.addEventListener("click", () => submit(null, undefined, { skipped: true }));
  nextButton?.addEventListener("click", () => {
    index += 1;
    if (index >= session.items.length) complete(); else render();
  });
  $("[data-restart]")?.addEventListener("click", () => {
    startSession();
    if (finish) finish.hidden = true;
    if (shell) shell.hidden = false;
    render();
  });

  startSession();
  render();

  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    stopTimer();
    pause();
  };
}
