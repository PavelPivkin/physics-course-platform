import { catalogSections, sectionIdForTopic, sectionTitle, topicTitle, type CatalogSectionId } from "./catalogTaxonomy.ts";

export type BoardFormulaForm = "vector" | "scalar" | "projection";

export interface BoardFormula {
  id: string;
  latex: string;
  label: string;
  topicIds: string[];
  kod: string;
  form: BoardFormulaForm;
  variantOf?: string;
}

export interface FormulaPaletteSection {
  id: string;
  title: string;
  formulas: BoardFormula[];
}

const F = (
  id: string,
  latex: string,
  label: string,
  topicIds: string[],
  kod: string,
  form: BoardFormulaForm = "scalar",
  variantOf?: string,
): BoardFormula => ({ id, latex, label, topicIds, kod, form, ...(variantOf ? { variantOf } : {}) });

/** Школьные формулы таблицы 2.1 кодификатора ОГЭ 2027. Качественные строки и практики не дублируем. */
export const boardFormulas: BoardFormula[] = [
  F("average-speed", "v = \\dfrac{s}{t}", "Средняя скорость", ["motion"], "1.2"),
  F("uniform-x", "x = x_0 + v_x t", "Координата при равномерном движении", ["motion"], "1.3", "projection"),
  F("accel-x", "x = x_0 + v_{0x}t + \\dfrac{a_x t^2}{2}", "Координата при равноускоренном движении", ["accelerated-motion"], "1.4", "projection"),
  F("accel-sx", "s_x = v_{0x}t + \\dfrac{a_x t^2}{2}", "Проекция перемещения", ["accelerated-motion"], "1.4", "projection"),
  F("accel-vx", "v_x = v_{0x} + a_x t", "Проекция скорости", ["accelerated-motion"], "1.4", "projection", "accel-v-vector"),
  F("accel-v-vector", "\\vec{v} = \\vec{v}_0 + \\vec{a}t", "Скорость, векторно", ["accelerated-motion"], "1.4", "vector", "accel-vx"),
  F("accel-v2", "v_x^2 - v_{0x}^2 = 2 a_x s_x", "Связь скоростей и перемещения", ["accelerated-motion"], "1.4", "projection"),
  F("free-fall-v", "v = v_0 + gt", "Свободное падение: скорость", ["accelerated-motion"], "1.5", "projection"),
  F("free-fall-h", "h = v_0 t + \\dfrac{gt^2}{2}", "Свободное падение: путь", ["accelerated-motion"], "1.5", "projection"),
  F("circle-speed", "v = \\dfrac{2\\pi R}{T}", "Скорость по окружности", ["circular-motion"], "1.6"),
  F("centripetal-a", "a_{\\text{ц}} = \\dfrac{v^2}{R}", "Центростремительное ускорение", ["circular-motion"], "1.6"),
  F("frequency", "\\nu = \\dfrac{1}{T}", "Частота и период", ["circular-motion"], "1.6"),
  F("density", "\\rho = \\dfrac{m}{V}", "Плотность", ["density"], "1.7"),
  F("force-sum-vector", "\\vec{R} = \\vec{F}_1 + \\vec{F}_2", "Сложение сил", ["forces"], "1.8", "vector", "force-sum-scalar"),
  F("force-sum-scalar", "R = F_1 + F_2", "Сложение сонаправленных сил", ["forces"], "1.8", "scalar", "force-sum-vector"),
  F("newton-vector", "\\vec{F} = m\\vec{a}", "Второй закон Ньютона", ["forces"], "1.10", "vector", "newton-projection"),
  F("newton-projection", "F_x = ma_x", "Второй закон Ньютона, проекция", ["forces"], "1.10", "projection", "newton-vector"),
  F("newton-third", "\\vec{F}_{21} = -\\vec{F}_{12}", "Третий закон Ньютона", ["forces"], "1.11", "vector"),
  F("friction", "F_{\\text{тр}} = \\mu N", "Сила трения скольжения", ["friction"], "1.12"),
  F("hooke", "F_{\\text{упр}} = k\\Delta \\ell", "Закон Гука", ["forces", "friction"], "1.13"),
  F("gravity-universal", "F = G\\dfrac{m_1 m_2}{R^2}", "Всемирное тяготение", ["gravity"], "1.14"),
  F("gravity-mg", "F_{\\text{тяж}} = mg", "Сила тяжести", ["gravity", "forces"], "1.14"),
  F("momentum-vector", "\\vec{p} = m\\vec{v}", "Импульс тела", ["momentum"], "1.15", "vector", "momentum-scalar"),
  F("momentum-scalar", "p = mv", "Модуль импульса", ["momentum"], "1.15", "scalar", "momentum-vector"),
  F("momentum-conservation-vector", "m_1\\vec{v}_1 + m_2\\vec{v}_2 = \\mathrm{const}", "Сохранение импульса", ["momentum"], "1.16", "vector", "momentum-conservation-1d"),
  F("momentum-conservation-1d", "m_1 v_1 + m_2 v_2 = \\mathrm{const}", "Сохранение импульса на прямой", ["momentum"], "1.16", "scalar", "momentum-conservation-vector"),
  F("work-angle", "A = Fs\\cos\\alpha", "Механическая работа", ["mechanical-energy"], "1.17", "scalar", "work-along"),
  F("work-along", "A = Fs", "Работа вдоль перемещения", ["mechanical-energy"], "1.17", "scalar", "work-angle"),
  F("mechanical-power", "N = \\dfrac{A}{t}", "Механическая мощность", ["mechanical-energy"], "1.17"),
  F("kinetic-energy", "E_{\\text{к}} = \\dfrac{mv^2}{2}", "Кинетическая энергия", ["mechanical-energy"], "1.18"),
  F("potential-energy", "E_{\\text{п}} = mgh", "Потенциальная энергия", ["mechanical-energy"], "1.18"),
  F("mechanical-energy", "E = E_{\\text{к}} + E_{\\text{п}}", "Механическая энергия", ["mechanical-energy"], "1.19"),
  F("energy-conservation", "E = \\mathrm{const}", "Сохранение механической энергии", ["mechanical-energy"], "1.19"),
  F("moment", "M = Fl", "Момент силы", ["simple-machines"], "1.20"),
  F("lever-balance", "M_1 + M_2 + \\ldots = 0", "Равновесие рычага", ["simple-machines"], "1.20"),
  F("efficiency", "\\eta = \\dfrac{A_{\\text{полезн}}}{A_{\\text{затрач}}}", "КПД механизма", ["simple-machines"], "1.20"),
  F("solid-pressure", "p = \\dfrac{F}{S}", "Давление твёрдого тела", ["pressure"], "1.21"),
  F("hydrostatic-pressure", "p = p_{\\text{атм}} + \\rho gh", "Гидростатическое давление", ["pressure"], "1.21"),
  F("archimedes", "F_{\\text{Арх}} = \\rho gV", "Сила Архимеда", ["archimedes"], "1.23"),
  F("oscillation-frequency", "\\nu = \\dfrac{1}{T}", "Частота колебаний", ["oscillations"], "1.24"),
  F("wave-length", "\\lambda = vT", "Длина волны", ["waves-sound"], "1.27"),
  F("heat-capacity", "Q = cm(t_2 - t_1)", "Нагревание и охлаждение", ["thermal-processes"], "2.8"),
  F("heat-balance", "Q_1 + Q_2 + \\ldots = 0", "Тепловой баланс", ["thermal-processes"], "2.9"),
  F("vaporization", "Q = Lm", "Парообразование", ["phase-transitions-humidity-boiling"], "2.10"),
  F("melting", "Q = \\lambda m", "Плавление", ["melting-crystallization"], "2.12"),
  F("combustion", "Q = qm", "Сгорание топлива", ["thermal-processes"], "2.13"),
  F("heat-engine", "\\eta = \\dfrac{A}{Q}", "КПД теплового двигателя", ["heat-engines"], "2.14"),
  F("coulomb", "F = k\\dfrac{q_1 q_2}{r^2}", "Закон Кулона", ["electrostatics"], "3.2"),
  F("current", "I = \\dfrac{q}{t}", "Сила тока", ["electric-circuit"], "3.6"),
  F("voltage", "U = \\dfrac{A}{q}", "Напряжение", ["electric-circuit"], "3.6"),
  F("resistivity", "R = \\rho\\dfrac{l}{S}", "Удельное сопротивление", ["resistance-and-circuits"], "3.7"),
  F("ohm", "I = \\dfrac{U}{R}", "Закон Ома", ["electric-circuit", "resistance-and-circuits"], "3.8"),
  F("series-r", "R = R_1 + R_2", "Последовательное соединение", ["resistance-and-circuits"], "3.9"),
  F("parallel-equal-r", "R = \\dfrac{R_1}{2}", "Параллельно, равные сопротивления", ["resistance-and-circuits"], "3.9"),
  F("parallel-r", "\\dfrac{1}{R} = \\dfrac{1}{R_1} + \\dfrac{1}{R_2}", "Параллельное соединение", ["resistance-and-circuits"], "3.9"),
  F("electric-work", "A = UIt", "Работа тока", ["electric-power"], "3.10"),
  F("electric-power", "P = UI", "Мощность тока", ["electric-power"], "3.10"),
  F("joule-lenz", "Q = I^2 Rt", "Закон Джоуля — Ленца", ["electric-power"], "3.11"),
  F("reflection", "\\alpha = \\beta", "Закон отражения", ["light-reflection"], "3.21"),
  F("refraction", "\\dfrac{\\sin\\alpha}{\\sin\\gamma} = n", "Закон преломления", ["refraction"], "3.22"),
  F("optical-power", "D = \\dfrac{1}{F}", "Оптическая сила линзы", ["light-and-lenses"], "3.24"),
  F("thin-lens", "\\dfrac{1}{d} + \\dfrac{1}{f} = \\dfrac{1}{F}", "Формула тонкой линзы", ["light-and-lenses"], "3.24"),
  F("mass-number", "\\sum A = \\mathrm{const}", "Сохранение массового числа", ["nuclear-reactions"], "4.5"),
  F("charge-number", "\\sum Z = \\mathrm{const}", "Сохранение зарядового числа", ["nuclear-reactions"], "4.5"),
];

export const boardFormulaById = new Map(boardFormulas.map((formula) => [formula.id, formula]));

/** Строки кодификатора, в которых есть школьная формула и должна быть хотя бы одна запись каталога. */
export const KOD_CODES_WITH_FORMULAS = [
  "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.10", "1.11", "1.12", "1.13", "1.14",
  "1.15", "1.16", "1.17", "1.18", "1.19", "1.20", "1.21", "1.23", "1.24", "1.27",
  "2.8", "2.9", "2.10", "2.12", "2.13", "2.14",
  "3.2", "3.6", "3.7", "3.8", "3.9", "3.10", "3.11", "3.21", "3.22", "3.24",
  "4.5",
] as const;

export function formulasMatchingTopics(topicIds: readonly string[], formulas: readonly BoardFormula[] = boardFormulas): BoardFormula[] {
  if (!topicIds.length) return [];
  const topics = new Set(topicIds);
  return formulas.filter((formula) => formula.topicIds.some((topicId) => topics.has(topicId)));
}

export function formulasGroupedByTopic(formulas: readonly BoardFormula[] = boardFormulas): Array<{ topicId: string; title: string; formulas: BoardFormula[] }> {
  const groups = new Map<string, BoardFormula[]>();
  for (const formula of formulas) {
    const topicId = formula.topicIds[0];
    if (!topicId) continue;
    const list = groups.get(topicId);
    if (list) list.push(formula);
    else groups.set(topicId, [formula]);
  }
  return [...groups].map(([topicId, items]) => ({ topicId, title: topicTitle(topicId), formulas: items }));
}

const SECTION_ORDER: CatalogSectionId[] = ["mechanics", "thermal", "electro", "quantum", "foundation", "language", "oge"];

/** Разделы кодификатора в фильтре палитры: короткие подписи, чтобы ряд уместился в шторку. */
export const formulaPaletteFilterSections: Array<{ id: CatalogSectionId; title: string }> = [
  { id: "mechanics", title: "Механика" },
  { id: "thermal", title: "Тепло" },
  { id: "electro", title: "Электричество" },
  { id: "quantum", title: "Кванты" },
];

export function parseFormulaPaletteSection(value: unknown): CatalogSectionId | "" {
  return formulaPaletteFilterSections.some((section) => section.id === value) ? value as CatalogSectionId : "";
}

export function formulaPaletteSections(
  topicIds: readonly string[] = [],
  formulas: readonly BoardFormula[] = boardFormulas,
  sectionId: CatalogSectionId | "" = "",
): FormulaPaletteSection[] {
  if (sectionId) {
    const items = formulas.filter((formula) => sectionIdForTopic(formula.topicIds[0] ?? "") === sectionId);
    if (!items.length) return [];
    const title = formulaPaletteFilterSections.find((section) => section.id === sectionId)?.title
      ?? catalogSections.find((section) => section.id === sectionId)?.title
      ?? sectionTitle(sectionId);
    return [{ id: sectionId, title, formulas: items }];
  }
  const matching = formulasMatchingTopics(topicIds, formulas);
  const matched = new Set(matching.map((formula) => formula.id));
  const rest = topicIds.length ? formulas.filter((formula) => !matched.has(formula.id)) : formulas;
  const sections: FormulaPaletteSection[] = [];
  if (matching.length) sections.push({ id: "topic", title: "По теме", formulas: matching });
  const bySection = new Map<CatalogSectionId, BoardFormula[]>();
  for (const formula of rest) {
    const section = sectionIdForTopic(formula.topicIds[0] ?? "");
    const list = bySection.get(section);
    if (list) list.push(formula);
    else bySection.set(section, [formula]);
  }
  for (const id of SECTION_ORDER) {
    const items = bySection.get(id);
    if (!items?.length) continue;
    sections.push({ id, title: catalogSections.find((section) => section.id === id)?.title ?? sectionTitle(id), formulas: items });
  }
  return sections;
}
