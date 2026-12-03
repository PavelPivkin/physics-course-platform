import type {
  BankQuestion,
  ClozeQuestion,
  MultiQuestion,
  NumberQuestion,
  QuestionItem,
  QuestionLevel,
  SingleQuestion,
} from "../types/assessment.ts";
import { graphNodeById } from "./intensiveGraph.ts";
import {
  foundationQuestions,
  frictionQuestions,
  thermalQuestions,
  type TrainerQuestion,
} from "./ogeModules.ts";
import { variant02Questions } from "./variant02.ts";

export type { BankQuestion, QuestionItem, QuestionLevel, SingleQuestion };

/** Теги узлов карты: по ним тесты фильтруются в каталоге `/practice/` и собираются пулы. */
export const nodeTags: Record<string, string[]> = {
  math: ["математика", "векторы", "степени"],
  si: ["единицы", "СИ"],
  basics: ["понятия"],
  motion: ["механика", "движение"],
  forces: ["механика", "силы"],
  friction: ["механика", "силы", "трение"],
  "thermal-processes": ["тепло", "теплота"],
  phase: ["тепло", "пар", "кипение"],
  "electric-circuit": ["электричество", "цепь"],
  optics: ["оптика", "линзы"],
};

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Стабильный идентификатор навыка: `узел.название-латиницей`. */
export function skillIdOf(node: string, skill: string): string {
  const slug = [...skill.toLowerCase()].map((char) => CYRILLIC[char] ?? char).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${node}.${slug}`;
}

type Authored = {
  id: string;
  node: string;
  level: QuestionLevel;
  skill: string;
  prompt: string;
  explanation: string;
  formula?: string;
  visual?: TrainerQuestion["visual"];
  hint?: string;
  timeLimitSec?: number;
  revision?: number;
  variants?: SingleQuestion["variants"];
};

/** Общие поля модели вопроса: темы, навыки, теги и ссылка на теорию выводятся из узла карты. */
function meta(raw: Authored) {
  const topicSlug = graphNodeById.get(raw.node)?.topicSlug;
  return {
    revision: raw.revision ?? 1,
    node: raw.node,
    level: raw.level,
    skill: raw.skill,
    skillIds: [skillIdOf(raw.node, raw.skill)],
    topicIds: topicSlug ? [topicSlug] : [],
    tags: nodeTags[raw.node] ?? [],
    prompt: raw.prompt,
    explanation: raw.explanation,
    ...(raw.formula ? { formula: raw.formula } : {}),
    ...(raw.visual ? { visual: raw.visual } : {}),
    ...(raw.hint ? { hint: raw.hint } : {}),
    ...(raw.timeLimitSec ? { timeLimitSec: raw.timeLimitSec } : {}),
    ...(raw.variants ? { variants: raw.variants } : {}),
    ...(topicSlug ? { theoryRef: { topicSlug } } : {}),
  };
}

const single = (raw: Authored & { options: string[]; answer: number }): SingleQuestion => ({
  ...meta(raw),
  kind: "single",
  id: raw.id,
  options: raw.options,
  answer: raw.answer,
});

const multi = (raw: Authored & { options: string[]; answers: number[] }): MultiQuestion => ({
  ...meta(raw),
  kind: "multi",
  id: raw.id,
  options: raw.options,
  answers: raw.answers,
});

const numeric = (raw: Authored & { value: number; unit?: string; format?: string; absTolerance?: number; relTolerance?: number }): NumberQuestion => ({
  ...meta(raw),
  kind: "number",
  id: raw.id,
  value: raw.value,
  ...(raw.unit ? { unit: raw.unit } : {}),
  ...(raw.format ? { format: raw.format } : {}),
  ...(raw.absTolerance !== undefined ? { absTolerance: raw.absTolerance } : {}),
  ...(raw.relTolerance !== undefined ? { relTolerance: raw.relTolerance } : {}),
});

const cloze = (raw: Authored & Pick<ClozeQuestion, "parts" | "terms" | "blanks">): ClozeQuestion => ({
  ...meta(raw),
  kind: "cloze",
  id: raw.id,
  parts: raw.parts,
  terms: raw.terms,
  blanks: raw.blanks,
});

type Tag = { node: string; level: QuestionLevel };

/** Метки существующих вопросов тренажёров. */
const existingTags: Record<string, Tag> = {
  f1: { node: "math", level: 1 },
  f2: { node: "math", level: 2 },
  f3: { node: "math", level: 2 },
  f4: { node: "math", level: 2 },
  f5: { node: "si", level: 1 },
  f6: { node: "si", level: 2 },
  f7: { node: "si", level: 1 },
  t1: { node: "thermal-processes", level: 1 },
  t2: { node: "thermal-processes", level: 1 },
  t3: { node: "thermal-processes", level: 2 },
  t4: { node: "thermal-processes", level: 2 },
  t5: { node: "thermal-processes", level: 2 },
  t6: { node: "thermal-processes", level: 1 },
  r1: { node: "friction", level: 1 },
  r2: { node: "friction", level: 2 },
  r3: { node: "friction", level: 2 },
  r4: { node: "friction", level: 3 },
  r5: { node: "friction", level: 2 },
};

const tagExisting = (questions: TrainerQuestion[]): SingleQuestion[] =>
  questions.map((question) => {
    const tag = existingTags[question.id];
    if (!tag) throw new Error(`Вопрос ${question.id} не размечен узлом карты`);
    return single({ ...question, ...tag });
  });

/** Новые вопросы для узлов, у которых раньше не было тренажёра. Задания авторские, не копии открытого банка ФИПИ. */
const newSingleQuestions: SingleQuestion[] = ([
  // Общие понятия
  { id: "b1", node: "basics", level: 1, skill: "Различать понятия", prompt: "Что из перечисленного является физической величиной?", options: ["Диффузия", "Скорость", "Секундомер", "Килограмм"], answer: 1, explanation: "Диффузия — явление, секундомер — прибор, килограмм — единица измерения. Скорость — величина: её можно измерить и записать числом с единицей." },
  { id: "b2", node: "basics", level: 1, skill: "Единицы величин", prompt: "В каких единицах в СИ измеряют силу?", options: ["Килограмм", "Джоуль", "Ньютон", "Паскаль"], answer: 2, explanation: "Единица силы в СИ — ньютон (Н). Джоуль — единица энергии и работы, паскаль — давления." },
  { id: "b3", node: "basics", level: 2, skill: "Векторные и скалярные величины", prompt: "Какая из величин является векторной?", options: ["Масса", "Сила", "Время", "Температура"], answer: 1, explanation: "У силы есть модуль и направление. Масса, время и температура характеризуются только числом." },
  { id: "b4", node: "basics", level: 2, skill: "Механическая работа", prompt: "Человек неподвижно держит тяжёлый чемодан. Совершает ли сила, с которой он действует на чемодан, механическую работу?", options: ["Да, потому что чемодан тяжёлый", "Да, потому что человек устаёт", "Нет, потому что перемещение равно нулю", "Нет, потому что сила равна нулю"], answer: 2, explanation: "Механическая работа появляется при перемещении тела. Сила есть (она уравновешивает силу тяжести), но перемещения нет, значит A = 0. Усталость мышц — отдельный физиологический процесс." },
  { id: "b5", node: "basics", level: 2, skill: "Механическая работа", prompt: "Сила 20 Н перемещает тело на 3 м вдоль направления силы. Какую работу совершила сила?", options: ["6,7 Дж", "23 Дж", "60 Дж", "17 Дж"], answer: 2, explanation: "Сила и перемещение сонаправлены: A = Fs = 20 · 3 = 60 Дж.", formula: "A = Fs" },

  // Единицы СИ (дополнение)
  { id: "s1", node: "si", level: 1, skill: "Перевод в СИ", prompt: "Выразите 1500 г в килограммах.", options: ["15 кг", "1,5 кг", "0,15 кг", "1 500 000 кг"], answer: 1, explanation: "В 1 кг 1000 г, поэтому 1500 г = 1500 / 1000 = 1,5 кг." },
  { id: "s2", node: "si", level: 2, skill: "Площадь и объём", prompt: "Объём 2 л равен…", options: ["2·10⁻³ м³", "2·10⁻² м³", "2 м³", "2·10³ м³"], answer: 0, explanation: "1 л = 1 дм³ = 10⁻³ м³, поэтому 2 л = 2·10⁻³ м³." },

  // Движение
  { id: "m1", node: "motion", level: 1, skill: "Средняя скорость", prompt: "Автомобиль проехал 150 км за 2 ч. Какова его средняя скорость?", options: ["300 км/ч", "75 км/ч", "148 км/ч", "0,013 км/ч"], answer: 1, explanation: "Средняя скорость — путь, делённый на время: 150 / 2 = 75 км/ч.", formula: "v = s / t" },
  { id: "m2", node: "motion", level: 2, skill: "Путь и перемещение", prompt: "Турист прошёл 3 км на север, затем 4 км на восток. Чему равен модуль его перемещения?", options: ["1 км", "5 км", "7 км", "12 км"], answer: 1, explanation: "Путь равен 3 + 4 = 7 км, а перемещение — это отрезок от начала до конца маршрута. Отрезки перпендикулярны, поэтому √(3² + 4²) = 5 км." },
  { id: "m3", node: "motion", level: 2, skill: "График x(t)", prompt: "Тело движется равномерно и прямолинейно. Как выглядит график x(t)?", options: ["Горизонтальная прямая", "Наклонная прямая", "Парабола", "Окружность"], answer: 1, explanation: "При постоянной скорости координата меняется линейно, а наклон прямой равен скорости. Горизонтальная прямая означает покой." },
  { id: "m4", node: "motion", level: 2, skill: "График x(t)", prompt: "Координата тела меняется по закону x = 5 + 2t (м). Чему равна скорость тела?", options: ["5 м/с", "2 м/с", "7 м/с", "10 м/с"], answer: 1, explanation: "В уравнении x = x₀ + vt коэффициент при t — скорость. Число 5 м — начальная координата." },
  { id: "m5", node: "motion", level: 3, skill: "Средняя скорость", prompt: "Тело двигалось 10 с со скоростью 4 м/с, затем 5 с со скоростью 10 м/с в том же направлении. Чему равна средняя скорость на всём пути?", options: ["7 м/с", "6 м/с", "8 м/с", "14 м/с"], answer: 1, explanation: "Путь: 4·10 + 10·5 = 90 м, время: 15 с, средняя скорость 90 / 15 = 6 м/с. Среднее арифметическое скоростей (7 м/с) верно только при равных промежутках пути или времени." },

  // Силы
  { id: "n1", node: "forces", level: 1, skill: "Третий закон Ньютона", prompt: "Тело покоится на горизонтальном столе. Какие силы уравновешивают друг друга?", options: ["Сила тяжести и сила реакции опоры", "Сила тяжести и вес тела", "Вес тела и сила реакции опоры", "Сила трения и сила тяжести"], answer: 0, explanation: "На тело действуют сила тяжести (вниз) и реакция опоры (вверх). Вес приложен к столу, а не к телу, поэтому вес и реакция опоры — пара сил взаимодействия, а не уравновешенные силы." },
  { id: "n2", node: "forces", level: 1, skill: "Сила упругости", prompt: "Пружина жёсткостью 100 Н/м растянута на 0,05 м. Чему равен модуль силы упругости?", options: ["2000 Н", "5 Н", "0,5 Н", "20 Н"], answer: 1, explanation: "Закон Гука: F = kΔl = 100 · 0,05 = 5 Н.", formula: "Fупр = kΔl" },
  { id: "n3", node: "forces", level: 2, skill: "Второй закон Ньютона", prompt: "Масса тела 3 кг, равнодействующая сил 12 Н. Каково ускорение тела?", options: ["36 м/с²", "9 м/с²", "4 м/с²", "0,25 м/с²"], answer: 2, explanation: "Из второго закона Ньютона a = F / m = 12 / 3 = 4 м/с².", formula: "a = F / m" },
  { id: "n4", node: "forces", level: 2, skill: "Третий закон Ньютона", prompt: "Земля притягивает яблоко с силой 2 Н. С какой по модулю силой яблоко притягивает Землю?", options: ["Много меньше 2 Н", "Ровно 2 Н", "Много больше 2 Н", "Не притягивает"], answer: 1, explanation: "По третьему закону Ньютона силы взаимодействия равны по модулю и противоположны по направлению. Разное ускорение объясняется разной массой тел." },
  { id: "n5", node: "forces", level: 3, skill: "Равнодействующая", prompt: "На тело массой 2 кг вдоль одной прямой действуют силы 8 Н вправо и 14 Н влево. Каково ускорение тела?", options: ["3 м/с², влево", "3 м/с², вправо", "11 м/с², влево", "1 м/с², вправо"], answer: 0, explanation: "Равнодействующая 14 − 8 = 6 Н направлена влево. Ускорение a = 6 / 2 = 3 м/с² сонаправлено с равнодействующей." },

  // Пар, влажность, кипение
  { id: "p1", node: "phase", level: 1, skill: "Испарение и конденсация", prompt: "Как называется переход вещества из газообразного состояния в жидкое?", options: ["Испарение", "Конденсация", "Кристаллизация", "Плавление"], answer: 1, explanation: "Газ → жидкость — конденсация. Обратный переход — парообразование (испарение или кипение)." },
  { id: "p2", node: "phase", level: 1, skill: "Кипение и давление", prompt: "Что происходит с температурой кипящей воды при постоянном внешнем давлении, пока она продолжает получать теплоту?", options: ["Растёт", "Падает", "Остаётся постоянной", "Сначала растёт, потом падает"], answer: 2, explanation: "Во время кипения подводимая энергия расходуется на образование пара, а температура жидкости не меняется." },
  { id: "p3", node: "phase", level: 2, skill: "Относительная влажность", prompt: "Относительная влажность воздуха 50 %. При этой температуре плотность насыщенного пара 20 г/м³. Какова плотность водяного пара в воздухе?", options: ["40 г/м³", "10 г/м³", "70 г/м³", "0,4 г/м³"], answer: 1, explanation: "Относительная влажность — отношение плотности пара к плотности насыщенного пара: ρ = 0,5 · 20 = 10 г/м³.", formula: "φ = ρ / ρнас · 100 %" },
  { id: "p4", node: "phase", level: 2, skill: "Кипение и давление", prompt: "В горах вода закипает при температуре ниже 100 °C, потому что…", options: ["в горах воздух холоднее", "внешнее давление меньше", "в воде меньше примесей", "вода там легче"], answer: 1, explanation: "Кипение начинается, когда давление насыщенного пара сравнивается с внешним давлением. В горах оно ниже, значит, и температура кипения ниже." },
  { id: "p5", node: "phase", level: 3, skill: "Теплота парообразования", prompt: "Сколько энергии нужно, чтобы превратить в пар 0,1 кг воды при температуре кипения? L = 2,3·10⁶ Дж/кг.", options: ["23 кДж", "230 кДж", "2,3 МДж", "23 МДж"], answer: 1, explanation: "Q = Lm = 2,3·10⁶ · 0,1 = 2,3·10⁵ Дж = 230 кДж.", formula: "Q = Lm" },

  // Электрическая цепь
  { id: "e1", node: "electric-circuit", level: 1, skill: "Приборы в цепи", prompt: "Каким прибором измеряют силу тока и как его включают в цепь?", options: ["Вольтметр, параллельно", "Амперметр, последовательно", "Амперметр, параллельно", "Вольтметр, последовательно"], answer: 1, explanation: "Силу тока измеряет амперметр, который включают последовательно с участком цепи. Вольтметр подключают параллельно." },
  { id: "e2", node: "electric-circuit", level: 1, skill: "Закон Ома", prompt: "Напряжение на участке цепи 12 В, сопротивление 4 Ом. Какова сила тока?", options: ["48 А", "3 А", "8 А", "0,33 А"], answer: 1, explanation: "Закон Ома для участка цепи: I = U / R = 12 / 4 = 3 А.", formula: "I = U / R" },
  { id: "e3", node: "electric-circuit", level: 2, skill: "Соединение резисторов", prompt: "Резисторы 6 Ом и 3 Ом соединены последовательно. Каково общее сопротивление?", options: ["2 Ом", "4,5 Ом", "9 Ом", "18 Ом"], answer: 2, explanation: "При последовательном соединении сопротивления складываются: 6 + 3 = 9 Ом." },
  { id: "e4", node: "electric-circuit", level: 2, skill: "Соединение резисторов", prompt: "Два одинаковых резистора по 10 Ом соединены параллельно. Каково общее сопротивление?", options: ["20 Ом", "10 Ом", "5 Ом", "2 Ом"], answer: 2, explanation: "При параллельном соединении двух одинаковых резисторов общее сопротивление вдвое меньше: 10 / 2 = 5 Ом." },
  { id: "e5", node: "electric-circuit", level: 3, skill: "Мощность тока", prompt: "Через лампу при напряжении 6 В течёт ток 0,5 А. Какова мощность лампы?", options: ["12 Вт", "3 Вт", "0,08 Вт", "6,5 Вт"], answer: 1, explanation: "Мощность электрического тока P = UI = 6 · 0,5 = 3 Вт.", formula: "P = UI" },

  // Оптика
  { id: "o1", node: "optics", level: 1, skill: "Ход лучей", prompt: "Какой луч после прохождения тонкой собирающей линзы не меняет направления?", options: ["Параллельный главной оптической оси", "Идущий через оптический центр линзы", "Идущий через фокус", "Любой луч"], answer: 1, explanation: "В модели тонкой линзы луч, проходящий через оптический центр, не преломляется. Параллельный оси луч после линзы идёт через фокус." },
  { id: "o2", node: "optics", level: 1, skill: "Оптическая сила", prompt: "Фокусное расстояние линзы 0,5 м. Чему равна её оптическая сила?", options: ["0,5 дптр", "2 дптр", "5 дптр", "0,25 дптр"], answer: 1, explanation: "Оптическая сила обратна фокусному расстоянию: D = 1 / F = 1 / 0,5 = 2 дптр.", formula: "D = 1 / F" },
  { id: "o3", node: "optics", level: 2, skill: "Изображение в линзе", prompt: "Предмет находится за двойным фокусным расстоянием собирающей линзы. Какое получится изображение?", options: ["Увеличенное, мнимое", "Уменьшенное, действительное, перевёрнутое", "Увеличенное, действительное", "Равное предмету, прямое"], answer: 1, explanation: "За двойным фокусом изображение действительное, перевёрнутое и уменьшенное; оно получается между F и 2F по другую сторону линзы." },
  { id: "o4", node: "optics", level: 2, skill: "Закон отражения", prompt: "Угол падения луча на плоское зеркало равен 30°. Чему равен угол между падающим и отражённым лучами?", options: ["30°", "60°", "90°", "120°"], answer: 1, explanation: "Угол отражения равен углу падения (по 30° от перпендикуляра к зеркалу), поэтому между лучами 30° + 30° = 60°." },
  { id: "o5", node: "optics", level: 3, skill: "Изображение в линзе", prompt: "Предмет находится между собирающей линзой и её фокусом. Какое получится изображение?", options: ["Действительное, перевёрнутое", "Мнимое, прямое, увеличенное", "Мнимое, прямое, уменьшенное", "Изображения нет"], answer: 1, explanation: "Внутри фокусного расстояния лучи после линзы расходятся. Продолжения лучей дают мнимое прямое увеличенное изображение — так работает лупа." },
] satisfies Array<Authored & { options: string[]; answer: number }>).map(single);

/**
 * Вопросы новых механик: число с единицей, несколько вариантов, пропуски.
 * У числовых вопросов есть экземпляры: другие числа при том же навыке.
 */
const richQuestions: QuestionItem[] = [
  numeric({
    id: "n-si-1", node: "si", level: 1, skill: "Перевод в СИ", timeLimitSec: 120, unit: "м/с",
    prompt: "Скорость автомобиля 72 км/ч. Выразите её в м/с.",
    hint: "В одном километре 1000 м, в одном часе 3600 с: достаточно разделить на 3,6.",
    explanation: "72 км/ч = 72 / 3,6 = 20 м/с.",
    value: 20,
    variants: [
      { id: "v1", prompt: "Скорость поезда 54 км/ч. Выразите её в м/с.", value: 15, explanation: "54 / 3,6 = 15 м/с." },
      { id: "v2", prompt: "Скорость мотоцикла 108 км/ч. Выразите её в м/с.", value: 30, explanation: "108 / 3,6 = 30 м/с." },
      { id: "v3", prompt: "Скорость велосипедиста 36 км/ч. Выразите её в м/с.", value: 10, explanation: "36 / 3,6 = 10 м/с." },
    ],
  }),
  numeric({
    id: "n-math-1", node: "math", level: 2, skill: "Степени", timeLimitSec: 120,
    prompt: "Вычислите (3·10⁴)·(2·10⁻²). Запишите ответ числом.",
    format: "Можно записать 600 или 6·10²",
    hint: "Коэффициенты перемножаем, показатели степеней складываем.",
    explanation: "3·2 = 6, показатели 4 + (−2) = 2, получаем 6·10² = 600.",
    value: 600,
    variants: [
      { id: "v1", prompt: "Вычислите (2·10³)·(4·10⁻¹). Запишите ответ числом.", value: 800, explanation: "2·4 = 8, показатели 3 + (−1) = 2, получаем 8·10² = 800." },
      { id: "v2", prompt: "Вычислите (5·10²)·(6·10⁻¹). Запишите ответ числом.", value: 300, explanation: "5·6 = 30, показатели 2 + (−1) = 1, получаем 30·10 = 300." },
    ],
  }),
  numeric({
    id: "n-thermal-1", node: "thermal-processes", level: 2, skill: "Выбор формулы", timeLimitSec: 150, unit: "кДж",
    prompt: "Какое количество теплоты нужно, чтобы нагреть 2 кг воды от 20 до 50 °C? c = 4200 Дж/(кг·°C). Ответ дайте в килоджоулях.",
    formula: "Q = cmΔT",
    hint: "Фазового перехода нет, значит нужна формула с изменением температуры. Не забудьте перевести джоули в килоджоули.",
    explanation: "ΔT = 30 °C, Q = 4200·2·30 = 252 000 Дж = 252 кДж.",
    value: 252,
    variants: [
      { id: "v1", prompt: "Какое количество теплоты нужно, чтобы нагреть 1 кг воды от 20 до 70 °C? c = 4200 Дж/(кг·°C). Ответ дайте в килоджоулях.", value: 210, explanation: "ΔT = 50 °C, Q = 4200·1·50 = 210 000 Дж = 210 кДж." },
      { id: "v2", prompt: "Какое количество теплоты нужно, чтобы нагреть 0,5 кг воды от 10 до 90 °C? c = 4200 Дж/(кг·°C). Ответ дайте в килоджоулях.", value: 168, explanation: "ΔT = 80 °C, Q = 4200·0,5·80 = 168 000 Дж = 168 кДж." },
    ],
  }),
  numeric({
    id: "n-friction-1", node: "friction", level: 2, skill: "Расчёт трения", timeLimitSec: 120, unit: "Н",
    prompt: "Брусок массой 5 кг скользит по горизонтальному столу. Коэффициент трения μ = 0,4, g = 10 Н/кг. Найдите силу трения скольжения.",
    formula: "F_{тр} = \u03bcN",
    hint: "На горизонтали реакция опоры равна силе тяжести: N = mg.",
    explanation: "N = mg = 50 Н, Fтр = μN = 0,4·50 = 20 Н.",
    value: 20,
    variants: [
      { id: "v1", prompt: "Брусок массой 4 кг скользит по горизонтальному столу. Коэффициент трения μ = 0,3, g = 10 Н/кг. Найдите силу трения скольжения.", value: 12, explanation: "N = mg = 40 Н, Fтр = 0,3·40 = 12 Н." },
      { id: "v2", prompt: "Брусок массой 6 кг скользит по горизонтальному столу. Коэффициент трения μ = 0,5, g = 10 Н/кг. Найдите силу трения скольжения.", value: 30, explanation: "N = mg = 60 Н, Fтр = 0,5·60 = 30 Н." },
    ],
  }),
  numeric({
    id: "n-friction-2", node: "friction", level: 3, skill: "Второй закон Ньютона", timeLimitSec: 180, unit: "м/с²",
    prompt: "Груз массой 5 кг тянут по горизонтали с силой 26 Н. Сила трения скольжения равна 6 Н. Найдите ускорение груза.",
    hint: "Сначала найдите равнодействующую вдоль движения: тяга минус трение.",
    explanation: "Равнодействующая 26 − 6 = 20 Н, a = F/m = 20/5 = 4 м/с².",
    value: 4,
    variants: [
      { id: "v1", prompt: "Груз массой 4 кг тянут по горизонтали с силой 18 Н. Сила трения скольжения равна 6 Н. Найдите ускорение груза.", value: 3, explanation: "Равнодействующая 18 − 6 = 12 Н, a = 12/4 = 3 м/с²." },
      { id: "v2", prompt: "Груз массой 2 кг тянут по горизонтали с силой 14 Н. Сила трения скольжения равна 4 Н. Найдите ускорение груза.", value: 5, explanation: "Равнодействующая 14 − 4 = 10 Н, a = 10/2 = 5 м/с²." },
    ],
  }),
  multi({
    id: "m-friction-1", node: "friction", level: 2, skill: "Модель силы",
    prompt: "Выберите все верные утверждения о силе трения.",
    options: [
      "Сила трения скольжения направлена против относительной скорости поверхностей",
      "Сила трения покоя всегда равна μN",
      "Трение покоя может разгонять тело, например при ходьбе",
      "Сила трения всегда уменьшает скорость тела",
    ],
    answers: [0, 2],
    explanation: "Трение покоя равно приложенной силе до предельного значения, а не всегда μN. Оно же позволяет идти и разгоняться: подошва не скользит назад. Поэтому трение не «всегда тормозит» тело — оно препятствует относительному скольжению поверхностей.",
  }),
  multi({
    id: "m-thermal-1", node: "thermal-processes", level: 2, skill: "Фазовый переход",
    prompt: "Какие процессы идут с поглощением энергии?",
    options: ["Плавление льда", "Парообразование воды", "Кристаллизация воды", "Конденсация пара"],
    answers: [0, 1],
    explanation: "Плавление и парообразование разрушают упорядоченность частиц, поэтому энергия поглощается. При кристаллизации и конденсации вещество, наоборот, отдаёт энергию.",
  }),
  cloze({
    id: "c-friction-1", node: "friction", level: 2, skill: "Модель силы", timeLimitSec: 90,
    parts: [
      "Сила трения скольжения направлена ", { blank: "b1" },
      " относительной скорости поверхностей. Пока шкаф не сдвинулся с места, сила трения покоя ", { blank: "b2" }, " приложенную силу.",
    ],
    prompt: "Вставьте пропущенные термины.",
    terms: [
      { id: "against", label: "против" }, { id: "along", label: "по направлению" }, { id: "perp", label: "перпендикулярно" },
      { id: "balances", label: "уравновешивает" }, { id: "exceeds", label: "превосходит" }, { id: "none", label: "не зависит от" },
    ],
    blanks: [
      { id: "b1", correct: "against", choices: ["against", "along", "perp"] },
      { id: "b2", correct: "balances", choices: ["balances", "exceeds", "none"] },
    ],
    explanation: "Трение скольжения мешает относительному скольжению, поэтому направлено против относительной скорости. Пока тело покоится, трение покоя по модулю равно приложенной силе и уравновешивает её.",
  }),
  cloze({
    id: "c-thermal-1", node: "thermal-processes", level: 2, skill: "Фазовый переход", timeLimitSec: 90,
    parts: [
      "Во время плавления кристаллического вещества его температура ", { blank: "b1" },
      ", а подводимая энергия идёт на ", { blank: "b2" }, ".",
    ],
    prompt: "Вставьте пропущенные термины.",
    terms: [
      { id: "const", label: "не меняется" }, { id: "rises", label: "растёт" }, { id: "falls", label: "падает" },
      { id: "destroy", label: "разрушение кристаллической решётки" }, { id: "faster", label: "ускорение движения молекул" }, { id: "cool", label: "охлаждение окружающей среды" },
    ],
    blanks: [
      { id: "b1", correct: "const", choices: ["const", "rises", "falls"] },
      { id: "b2", correct: "destroy", choices: ["destroy", "faster", "cool"] },
    ],
    explanation: "Энергия расходуется на разрушение кристаллической решётки, а не на ускорение частиц, поэтому на графике нагревания появляется горизонтальный участок.",
  }),
  cloze({
    id: "c-basics-1", node: "basics", level: 1, skill: "Векторные и скалярные величины", timeLimitSec: 90,
    parts: [
      "Скалярная величина полностью задаётся ", { blank: "b1" }, ", а у векторной величины есть ещё ", { blank: "b2" }, ".",
    ],
    prompt: "Вставьте пропущенные термины.",
    terms: [
      { id: "value", label: "числовым значением" }, { id: "direction", label: "направление" }, { id: "colour", label: "цвет" },
      { id: "mass", label: "масса" }, { id: "time", label: "время" },
    ],
    blanks: [
      { id: "b1", correct: "value", choices: ["value", "direction", "colour"] },
      { id: "b2", correct: "direction", choices: ["mass", "direction", "time"] },
    ],
    explanation: "Температуру или время достаточно записать числом. Для силы или скорости важно ещё направление.",
  }),
];

/** Полный банк: все механики. */
export const questionBank: QuestionItem[] = [
  ...tagExisting(foundationQuestions),
  ...tagExisting(thermalQuestions),
  ...tagExisting(frictionQuestions),
  ...newSingleQuestions,
  ...richQuestions,
  ...variant02Questions,
];

/** Вопросы с одним верным вариантом: «Пятиминутка», дуэли и квиз пока работают только с ними. */
export const singleQuestions: SingleQuestion[] = questionBank.filter(
  (question): question is SingleQuestion => question.kind === "single",
);

export const singleById = new Map<string, SingleQuestion>(singleQuestions.map((question) => [question.id, question]));

export const questionById = new Map<string, QuestionItem>(questionBank.map((question) => [question.id, question]));

export function questionsForNodeIds(nodeIds: string[]): QuestionItem[] {
  const wanted = new Set(nodeIds);
  return questionBank.filter((question) => wanted.has(question.node));
}
