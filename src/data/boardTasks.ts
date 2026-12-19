import { boardTasks, curriculumModules } from "./ogeModules.ts";
import type { VisualNeed } from "./catalogTaxonomy.ts";
import { variant02BoardTasks } from "./variant02.ts";

/** Учебный материал общий; решения и права принадлежат отдельным пользовательским доскам. */
export interface BoardTaskDefinition {
  id: string;
  revision: number;
  title: string;
  statement: string;
  topicIds: string[];
  skillIds: string[];
  theoryHref: string;
  source: string;
  answer: string;
  solution: string[];
  scene: "friction-spring" | "momentum-skater-recoil" | "statement" | null;
  needsVisual?: VisualNeed;
  /** Номер задания бланка ОГЭ, 1–22. Нет поля — задача в экзаменационную сумму не входит. */
  ogeTask?: number;
}

export const frictionSpringTask: BoardTaskDefinition = {
  id: "friction-spring", revision: 1,
  title: "Коробка, пружина и трение",
  statement: "Коробку массой 10 кг равномерно и прямолинейно тянут по горизонтальной поверхности горизонтальной пружиной жёсткостью 200 Н/м. Удлинение пружины 0,2 м. Чему равен коэффициент трения? Примите g = 10 Н/кг.",
  topicIds: ["friction"], skillIds: ["friction-coefficient", "newton-second-law", "hooke-law"],
  theoryHref: "learn/friction/", source: "Учебная задача", answer: "0,4",
  solution: ["При равномерном движении силы скомпенсированы.", "N = mg; Fтр = μN; Fупр = kΔℓ.", "μ = kΔℓ/(mg) = 0,4."],
  scene: "friction-spring",
};

export const momentumSkaterRecoilTask: BoardTaskDefinition = {
  id: "momentum-skater-recoil", revision: 1,
  title: "Бросок и откат конькобежца",
  statement: "Конькобежец массой 48 кг, стоя на льду, бросает горизонтально рюкзак массой 3 кг. После броска конькобежец откатывается на 2,5 м до остановки. Коэффициент трения коньков о лёд равен 0,02. С какой скоростью был брошен рюкзак? Примите g = 10 Н/кг.",
  topicIds: ["momentum"], skillIds: ["momentum-conservation", "braking-distance", "friction-force"],
  theoryHref: "learn/momentum/", source: "Авторский аналог механики задания 21 распарсенного варианта 11", answer: "16 м/с",
  solution: [
    "По тормозному пути: u = √(2μgs) = 1 м/с.",
    "За короткое время броска внешним действием по горизонтали пренебрегаем: 0 = mv − Mu.",
    "v = Mu/m = 16 м/с.",
  ],
  scene: "momentum-skater-recoil",
  ogeTask: 21,
};

/** Условие сверено со страницей 104 (страница PDF 8); g добавлено для однозначной проверки. */
export const variant11Task21: BoardTaskDefinition = {
  id: "variant-11-task-21", revision: 1,
  title: "Вариант 11 · №21 · Бросок и откат конькобежца",
  statement: "Конькобежец массой 60 кг, стоя на коньках на льду, бросает вперёд в горизонтальном направлении предмет массой 3 кг и откатывается назад на 1,6 м. Коэффициент трения коньков о лёд 0,02. Найдите скорость, с которой был брошен предмет.\n\nДля расчёта на доске ускорение свободного падения примите равным 10 Н/кг. Скорость предмета определите относительно льда; импульсом силы трения за короткое время броска пренебрегите.",
  topicIds: ["momentum", "friction"],
  skillIds: ["momentum-conservation", "braking-distance", "friction-force"],
  theoryHref: "learn/momentum/",
  source: "Национальное образование, 2027. ОГЭ. Типовые экзаменационные варианты. Вариант 11, №21, с. 104. Учебный сборник; условие сверено с PDF проекта.",
  answer: "16 м/с",
  solution: [
    "После броска конькобежец тормозит под действием трения: $N=Mg$, $F_{\\text{тр}}=\\mu Mg$, $a=\\mu g=0{,}2\\,\\text{м/с}^2$.",
    "По тормозному пути находим модуль скорости сразу после броска: $u=\\sqrt{2\\mu gs}=0{,}8\\,\\text{м/с}$.",
    "За время броска сохраняется горизонтальная проекция импульса системы «конькобежец + предмет». Ось направим в сторону броска: $0=mv-Mu$.",
    "Скорость предмета относительно льда: $v=\\frac{M}{m}u=\\frac{60}{3}\\cdot0{,}8=16\\,\\text{м/с}$. Масса конькобежца не включает массу предмета.",
  ],
  scene: "momentum-skater-recoil", ogeTask: 21,
};

export const boardTaskRegistry: BoardTaskDefinition[] = [frictionSpringTask, momentumSkaterRecoilTask, variant11Task21, ...boardTasks.map((task): BoardTaskDefinition => {
  const module = curriculumModules.find((item) => item.id === task.module)!;
  return {
    id: task.id, revision: 1, title: `${module.title} · ${task.skill}`,
    statement: task.statement, topicIds: [module.theoryHref.split("/")[1]],
    skillIds: [`board-${task.id}`], theoryHref: module.theoryHref,
    source: task.origin, answer: task.answer, solution: task.solution,
    // Диаграммы требуют переноса в сцену; не предлагаем неполное условие.
    scene: task.visual ? null : "statement",
  };
}), ...variant02BoardTasks];
export const boardTaskById = new Map(boardTaskRegistry.map((task) => [task.id, task]));
export const boardTasksForTopic = (slug: string) => boardTaskRegistry.filter((task) => task.scene && task.topicIds.includes(slug));

export type BoardTaskOpenMode = "guided" | "seminar" | "template";
const SEMINAR_TASK_SUFFIX = "::seminar";
const TEMPLATE_TASK_SUFFIX = "::template";

export function parseBoardTaskOpenMode(value: unknown): BoardTaskOpenMode {
  if (value === "seminar") return "seminar";
  if (value === "template") return "template";
  return "guided";
}

/** Как task_id лежит в базе: семинар и «без подсказок» отделены суффиксом, чтобы не пересечься с guided-доской. */
export function storedBoardTaskId(taskId: string | null, mode: BoardTaskOpenMode = "guided"): string | null {
  if (!taskId) return null;
  if (mode === "seminar") return `${taskId}${SEMINAR_TASK_SUFFIX}`;
  if (mode === "template") return `${taskId}${TEMPLATE_TASK_SUFFIX}`;
  return taskId;
}

export function displayedBoardTaskId(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (stored.endsWith(SEMINAR_TASK_SUFFIX)) return stored.slice(0, -SEMINAR_TASK_SUFFIX.length);
  if (stored.endsWith(TEMPLATE_TASK_SUFFIX)) return stored.slice(0, -TEMPLATE_TASK_SUFFIX.length);
  return stored;
}

export function localTaskBoardId(taskId: string, mode: BoardTaskOpenMode = "guided"): string {
  if (mode === "seminar") return `local-task-${taskId}-seminar`;
  if (mode === "template") return `local-task-${taskId}-template`;
  return `local-task-${taskId}`;
}

export function boardTaskHref(id: string, mode?: BoardTaskOpenMode) {
  if (mode === "seminar") return `canvas/?task=${encodeURIComponent(id)}&mode=seminar`;
  if (mode === "template") return `canvas/?task=${encodeURIComponent(id)}&mode=template`;
  return `canvas/?task=${encodeURIComponent(id)}`;
}

export function homeworkBoardHref(taskId: string, assignmentId: string, itemId: string) {
  return `canvas/?task=${encodeURIComponent(taskId)}&a=${encodeURIComponent(assignmentId)}&i=${encodeURIComponent(itemId)}`;
}

export const HOMEWORK_BOARD_PAUSE_KEY = "physics-homework-board-pause";
