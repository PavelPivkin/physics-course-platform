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

export const boardTaskRegistry: BoardTaskDefinition[] = [frictionSpringTask, momentumSkaterRecoilTask, ...boardTasks.map((task): BoardTaskDefinition => {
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
export const boardTaskHref = (id: string, mode?: BoardTaskOpenMode) =>
  mode === "seminar" ? `canvas/?task=${encodeURIComponent(id)}&mode=seminar` : `canvas/?task=${encodeURIComponent(id)}`;

export type BoardTaskOpenMode = "guided" | "seminar";
const SEMINAR_TASK_SUFFIX = "::seminar";

export function parseBoardTaskOpenMode(value: unknown): BoardTaskOpenMode {
  return value === "seminar" ? "seminar" : "guided";
}

/** Как task_id лежит в базе: семинар отделён суффиксом, чтобы не пересечься с guided-доской. */
export function storedBoardTaskId(taskId: string | null, mode: BoardTaskOpenMode = "guided"): string | null {
  if (!taskId) return null;
  return mode === "seminar" ? `${taskId}${SEMINAR_TASK_SUFFIX}` : taskId;
}

export function displayedBoardTaskId(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return stored.endsWith(SEMINAR_TASK_SUFFIX) ? stored.slice(0, -SEMINAR_TASK_SUFFIX.length) : stored;
}

export function localTaskBoardId(taskId: string, mode: BoardTaskOpenMode = "guided"): string {
  return mode === "seminar" ? `local-task-${taskId}-seminar` : `local-task-${taskId}`;
}
