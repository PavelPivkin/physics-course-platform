export type GraphLaneId = "foundation" | "mechanics" | "thermal" | "electro" | "final";
export type GraphNodeKind = "skill" | "boss" | "final";

export interface GraphLane {
  id: GraphLaneId;
  title: string;
  summary: string;
  accent: string;
}

export interface GraphNode {
  id: string;
  lane: GraphLaneId;
  kind: GraphNodeKind;
  title: string;
  /** Короткая подпись под узлом на узком экране. */
  short: string;
  summary: string;
  skills: string[];
  /** Узел открывается, когда пройдены все перечисленные. */
  prerequisites: string[];
  /** Бесплатный узел доступен без подписки. */
  freeTier: boolean;
  /** Слаг темы из `catalog.ts` для ссылки на теорию. */
  topicSlug?: string;
  presentationSlug?: string;
  /** Тематический тест из `tests.ts`: тот же `testId`, что в теории и лекции. */
  testId?: string;
  trainerHref?: string;
  tasksModule?: string;
}

export const graphLanes: GraphLane[] = [
  { id: "foundation", title: "Фундамент", summary: "Математика, единицы и язык физики — без них не решается ни одна ветка.", accent: "00" },
  { id: "mechanics", title: "Механика", summary: "Движение, законы Ньютона и трение.", accent: "ΣF" },
  { id: "thermal", title: "Тепло", summary: "МКТ, тепловой баланс, пар и влажность.", accent: "Q" },
  { id: "electro", title: "Ток и свет", summary: "Электрическая цепь и собирающая линза.", accent: "I" },
  { id: "final", title: "Финиш", summary: "Итоговый мини-пробник по всем веткам.", accent: "ОГЭ" },
];

export const graphNodes: GraphNode[] = [
  {
    id: "math", lane: "foundation", kind: "skill", title: "Математика для физики", short: "Математика",
    summary: "Векторы, выражение величины из формулы, степени и стандартный вид числа.",
    skills: ["Сложение векторов", "Выражение формул", "Степени", "Стандартный вид"],
    prerequisites: [], freeTier: true, topicSlug: "math-foundations", presentationSlug: "math-foundations",
    testId: "math-si", trainerHref: "practice/test/math-si/", tasksModule: "math",
  },
  {
    id: "si", lane: "foundation", kind: "skill", title: "Единицы и СИ", short: "Единицы СИ",
    summary: "Приставки, площади, объёмы, составные единицы и обратные переводы.",
    skills: ["Перевод в СИ", "Площадь и объём", "Обратный перевод"],
    prerequisites: [], freeTier: true, topicSlug: "si-units", presentationSlug: "math-foundations",
    testId: "math-si", trainerHref: "practice/test/math-si/", tasksModule: "si",
  },
  {
    id: "basics", lane: "foundation", kind: "skill", title: "Общие физические понятия", short: "Понятия",
    summary: "Явление, величина, единица, масса, сила и механическая работа.",
    skills: ["Различать понятия", "Единицы величин", "Векторные и скалярные величины", "Механическая работа"],
    prerequisites: [], freeTier: true, topicSlug: "physics-basics", trainerHref: "practice/term-sorter/",
  },
  {
    id: "motion", lane: "mechanics", kind: "skill", title: "Описание движения", short: "Движение",
    summary: "Путь, перемещение, скорость и график координаты.",
    skills: ["Средняя скорость", "Путь и перемещение", "График x(t)"],
    prerequisites: ["math", "si"], freeTier: false, topicSlug: "motion",
  },
  {
    id: "forces", lane: "mechanics", kind: "skill", title: "Законы Ньютона и силы", short: "Силы",
    summary: "Равнодействующая, второй и третий законы Ньютона, сила упругости.",
    skills: ["Равнодействующая", "Второй закон Ньютона", "Третий закон Ньютона", "Сила упругости"],
    prerequisites: ["motion"], freeTier: false, topicSlug: "forces",
  },
  {
    id: "friction", lane: "mechanics", kind: "skill", title: "Сила трения", short: "Трение",
    summary: "Виды трения, направление силы и расчёт через реакцию опоры.",
    skills: ["Направление силы", "Трение покоя", "Расчёт трения", "Второй закон Ньютона"],
    prerequisites: ["forces"], freeTier: false, topicSlug: "friction", presentationSlug: "friction",
    testId: "friction", trainerHref: "practice/test/friction/", tasksModule: "friction",
  },
  {
    id: "boss-mechanics", lane: "mechanics", kind: "boss", title: "Контрольный узел: механика", short: "Босс: механика",
    summary: "Смешанные вопросы по движению, силам и трению.",
    skills: ["Применение законов Ньютона", "Чтение графиков"],
    prerequisites: ["friction"], freeTier: false,
  },
  {
    id: "thermal-processes", lane: "thermal", kind: "skill", title: "Тепловые процессы", short: "Теплота",
    summary: "Температура, количество теплоты, фазовые переходы и тепловой баланс.",
    skills: ["Выбор формулы процесса", "График нагревания", "Тепловой баланс", "Сгорание топлива"],
    prerequisites: ["math", "si"], freeTier: false, topicSlug: "thermal-processes", presentationSlug: "thermal-balance",
    testId: "thermal-balance", trainerHref: "practice/test/thermal-balance/", tasksModule: "thermal",
  },
  {
    id: "phase", lane: "thermal", kind: "skill", title: "Пар, влажность, кипение", short: "Пар и кипение",
    summary: "Испарение, конденсация, влажность воздуха и условие кипения.",
    skills: ["Испарение и конденсация", "Относительная влажность", "Кипение и давление", "Теплота парообразования"],
    prerequisites: ["thermal-processes"], freeTier: false, topicSlug: "phase-transitions-humidity-boiling",
    presentationSlug: "phase-transitions-humidity-boiling",
  },
  {
    id: "boss-thermal", lane: "thermal", kind: "boss", title: "Контрольный узел: тепло", short: "Босс: тепло",
    summary: "Смешанные вопросы по тепловым процессам, влажности и кипению.",
    skills: ["Тепловой баланс", "Фазовые переходы"],
    prerequisites: ["phase"], freeTier: false,
  },
  {
    id: "electric-circuit", lane: "electro", kind: "skill", title: "Электрическая цепь", short: "Цепь",
    summary: "Ток, напряжение, сопротивление, последовательное и параллельное соединение, мощность.",
    skills: ["Приборы в цепи", "Закон Ома", "Соединение резисторов", "Мощность тока"],
    prerequisites: ["math", "si"], freeTier: false, topicSlug: "electric-circuit",
  },
  {
    id: "optics", lane: "electro", kind: "skill", title: "Свет и линзы", short: "Линзы",
    summary: "Ход лучей, оптическая сила и изображения в собирающей линзе.",
    skills: ["Ход лучей", "Оптическая сила", "Изображение в линзе", "Закон отражения"],
    prerequisites: ["basics"], freeTier: false, topicSlug: "light-and-lenses",
  },
  {
    id: "boss-electro", lane: "electro", kind: "boss", title: "Контрольный узел: ток и свет", short: "Босс: ток и свет",
    summary: "Смешанные вопросы по цепям и оптике.",
    skills: ["Расчёт цепи", "Построение изображения"],
    prerequisites: ["electric-circuit", "optics"], freeTier: false,
  },
  {
    id: "boss-final", lane: "final", kind: "final", title: "Мини-пробник ОГЭ", short: "Пробник",
    summary: "Итоговый тест по всем веткам: механика, тепло, электричество и оптика.",
    skills: ["Смешанные задания ОГЭ"],
    prerequisites: ["boss-mechanics", "boss-thermal", "boss-electro"], freeTier: false,
  },
];

export const graphNodeById = new Map(graphNodes.map((node) => [node.id, node]));

export const REFRESH_AFTER_DAYS = 14;
export const NODE_PASS_RATIO = 0.7;
