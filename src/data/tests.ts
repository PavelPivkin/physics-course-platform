import type { TestDefinition } from "../types/assessment.ts";

/**
 * Тематические тесты. Один `id` используется во всех точках входа: в начале и в конце теории,
 * на последнем слайде лекции, в карточке Интенсива и в каталоге `/practice/`.
 * Тест хранит не копии вопросов, а ядро и правила выборки из банка (`questionBank.ts`).
 */
export const tests: TestDefinition[] = [
  {
    id: "math-si",
    title: "Математика и единицы СИ",
    eyebrow: "Математическая подготовка · СИ",
    description: "Короткий диагностический раунд: векторы, выражение формул, степени десяти, площадь, скорость и переводы единиц. Часть вопросов меняется от раза к разу.",
    topicIds: ["math-foundations", "si-units"],
    tags: ["математика", "единицы", "СИ", "векторы", "степени"],
    section: "Основа",
    theoryRef: { topicSlug: "math-foundations" },
    coreQuestionIds: ["f1", "f2", "f3", "f5"],
    variablePools: [
      { id: "number", nodes: ["math", "si"], kinds: ["number"], count: 1 },
      { id: "mixed", nodes: ["math", "si"], count: 2 },
    ],
    passRatio: 0.7,
    legacyPath: "practice/foundation/",
  },
  {
    id: "thermal-balance",
    title: "Тепловые явления и баланс",
    eyebrow: "ОГЭ · тепловые явления",
    description: "Фазовые переходы, выбор формулы, график нагревания, столбчатая диаграмма и тепловой баланс.",
    topicIds: ["thermal-processes"],
    tags: ["тепло", "теплота"],
    section: "Тепловые",
    theoryRef: { topicSlug: "thermal-processes" },
    coreQuestionIds: ["t1", "t4", "t5"],
    variablePools: [
      { id: "number", nodes: ["thermal-processes"], kinds: ["number"], count: 1 },
      { id: "rich", nodes: ["thermal-processes"], kinds: ["multi", "cloze"], count: 1 },
      { id: "mixed", nodes: ["thermal-processes"], count: 2 },
    ],
    passRatio: 0.7,
    legacyPath: "practice/thermal/",
  },
  {
    id: "friction",
    title: "Сила трения",
    eyebrow: "Механика · сила трения",
    description: "Сначала определяем попытку относительного скольжения, затем направление силы и только после этого считаем.",
    topicIds: ["friction"],
    tags: ["механика", "силы", "трение"],
    section: "Механические",
    theoryRef: { topicSlug: "friction" },
    coreQuestionIds: ["r1", "r2", "r5"],
    variablePools: [
      { id: "number", nodes: ["friction"], kinds: ["number"], count: 1 },
      { id: "rich", nodes: ["friction"], kinds: ["multi", "cloze"], count: 1 },
      { id: "mixed", nodes: ["friction"], count: 1 },
    ],
    passRatio: 0.7,
    legacyPath: "practice/friction/",
  },
  {
    id: "variant-02",
    title: "Вариант 2 · короткий прогон",
    eyebrow: "ОГЭ · самостоятельный аналог",
    description: "Шестнадцать заданий по каркасу варианта 2: понятия, приборы, графики, цепь, ядро и качественные выводы. Формулировки авторские. Порядок как на экзамене, набор не меняется.",
    topicIds: ["physics-basics", "density", "motion", "electric-field", "mechanical-energy", "forces", "phase-transitions-humidity-boiling", "electric-circuit", "electric-power", "atomic-nucleus", "momentum", "magnetic-field", "accelerated-motion", "thermal-equilibrium", "refraction"],
    tags: ["ОГЭ", "вариант"],
    section: "ОГЭ",
    showOnTopicPage: false,
    theoryRef: { topicSlug: "physics-basics" },
    coreQuestionIds: ["v2-01", "v2-02", "v2-03", "v2-04", "v2-05", "v2-06", "v2-07", "v2-08", "v2-09", "v2-10", "v2-11", "v2-12", "v2-13", "v2-14", "v2-15", "v2-16"],
    variablePools: [],
    passRatio: 0.7,
  },
];

export const testById = new Map(tests.map((test) => [test.id, test]));

/** Все теги тестов для фильтра в каталоге. */
export const testTags: string[] = [...new Set(tests.flatMap((test) => test.tags))].sort((a, b) => a.localeCompare(b, "ru"));

/** Тест темы по слагу страницы теории: первый подходящий. */
export function testForTopic(topicSlug: string): TestDefinition | undefined {
  return tests.find((test) => test.showOnTopicPage !== false && test.topicIds.includes(topicSlug));
}
