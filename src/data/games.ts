export interface PairMatchItem {
  id: string;
  left: string;
  leftHint: string;
  right: string;
  rightHint: string;
  explanation: string;
}

export const devicePrinciplePairs: PairMatchItem[] = [
  {
    id: "electric-motor",
    left: "Электродвигатель",
    leftHint: "устройство",
    right: "Действие магнитного поля на проводник с током",
    rightHint: "явление",
    explanation: "Сила со стороны магнитного поля действует на проводники обмотки с током и создаёт вращающий момент.",
  },
  {
    id: "generator",
    left: "Электрогенератор",
    leftHint: "устройство",
    right: "Электромагнитная индукция",
    rightHint: "явление",
    explanation: "При изменении магнитного потока через контур возникает индукционная ЭДС.",
  },
  {
    id: "hydraulic-press",
    left: "Гидравлический пресс",
    leftHint: "устройство",
    right: "Закон Паскаля",
    rightHint: "закон",
    explanation: "Давление, производимое на жидкость, передаётся без изменения во все стороны.",
  },
  {
    id: "hydrometer",
    left: "Ареометр",
    leftHint: "прибор",
    right: "Закон Архимеда",
    rightHint: "закон",
    explanation: "Глубина погружения поплавка определяется равновесием силы тяжести и выталкивающей силы.",
  },
  {
    id: "liquid-thermometer",
    left: "Жидкостный термометр",
    leftHint: "прибор",
    right: "Тепловое расширение жидкости",
    rightHint: "явление",
    explanation: "При изменении температуры меняется объём термометрической жидкости и высота её столбика.",
  },
  {
    id: "dynamometer",
    left: "Пружинный динамометр",
    leftHint: "прибор",
    right: "Закон Гука",
    rightHint: "закон",
    explanation: "В пределах упругой деформации удлинение пружины пропорционально приложенной силе.",
  },
  {
    id: "lever-scales",
    left: "Рычажные весы",
    leftHint: "прибор",
    right: "Условие равновесия рычага",
    rightHint: "закон",
    explanation: "Весы находятся в равновесии, когда моменты сил относительно оси уравновешивают друг друга.",
  },
  {
    id: "magnifier",
    left: "Лупа",
    leftHint: "оптический прибор",
    right: "Преломление света в собирающей линзе",
    rightHint: "явление",
    explanation: "Собирающая линза преломляет лучи и при положении предмета внутри фокуса даёт увеличенное мнимое изображение.",
  },
  {
    id: "periscope",
    left: "Перископ",
    leftHint: "оптический прибор",
    right: "Закон отражения света",
    rightHint: "закон",
    explanation: "Зеркала изменяют направление лучей; угол отражения равен углу падения.",
  },
  {
    id: "pinhole-camera",
    left: "Камера-обскура",
    leftHint: "оптическое устройство",
    right: "Прямолинейное распространение света",
    rightHint: "явление",
    explanation: "Узкий пучок от каждой точки предмета проходит через отверстие прямолинейно и создаёт перевёрнутое изображение.",
  },
  {
    id: "incandescent-lamp",
    left: "Лампа накаливания",
    leftHint: "устройство",
    right: "Тепловое действие электрического тока",
    rightHint: "явление",
    explanation: "Электрический ток нагревает нить до высокой температуры, при которой она излучает видимый свет.",
  },
  {
    id: "electroscope",
    left: "Электроскоп",
    leftHint: "прибор",
    right: "Отталкивание одноимённых зарядов",
    rightHint: "явление",
    explanation: "Получив одинаковые заряды, листочки или стрелка электроскопа отталкиваются.",
  },
];

export const instrumentQuantityPairs: PairMatchItem[] = [
  { id: "ruler", left: "Линейка", leftHint: "прибор", right: "Длина", rightHint: "м", explanation: "Линейкой сравнивают длину объекта с нанесённой шкалой." },
  { id: "stopwatch", left: "Секундомер", leftHint: "прибор", right: "Время", rightHint: "с", explanation: "Секундомер измеряет длительность временного интервала." },
  { id: "thermometer", left: "Термометр", leftHint: "прибор", right: "Температура", rightHint: "°C или K", explanation: "Термометр устанавливает температуру после достижения теплового равновесия с телом." },
  { id: "scales", left: "Весы", leftHint: "прибор", right: "Масса", rightHint: "кг", explanation: "Школьные весы используют для определения массы тела." },
  { id: "dynamometer-force", left: "Динамометр", leftHint: "прибор", right: "Сила", rightHint: "Н", explanation: "Динамометр определяет силу по деформации упругого элемента." },
  { id: "speedometer", left: "Спидометр", leftHint: "прибор", right: "Скорость", rightHint: "м/с или км/ч", explanation: "Спидометр показывает модуль скорости движения транспортного средства." },
  { id: "ammeter", left: "Амперметр", leftHint: "прибор", right: "Сила тока", rightHint: "А", explanation: "Амперметр включают последовательно с участком цепи." },
  { id: "voltmeter", left: "Вольтметр", leftHint: "прибор", right: "Напряжение", rightHint: "В", explanation: "Вольтметр подключают параллельно участку цепи." },
  { id: "ohmmeter", left: "Омметр", leftHint: "прибор", right: "Электрическое сопротивление", rightHint: "Ом", explanation: "Омметр служит для измерения сопротивления участка или элемента." },
  { id: "wattmeter", left: "Ваттметр", leftHint: "прибор", right: "Электрическая мощность", rightHint: "Вт", explanation: "Ваттметр измеряет мощность электрического тока." },
  { id: "barometer", left: "Барометр", leftHint: "прибор", right: "Атмосферное давление", rightHint: "Па", explanation: "Барометр измеряет давление атмосферы." },
  { id: "manometer", left: "Манометр", leftHint: "прибор", right: "Давление жидкости или газа", rightHint: "Па", explanation: "Манометр измеряет давление среды, например газа в сосуде." },
  { id: "hydrometer-density", left: "Ареометр", leftHint: "прибор", right: "Плотность жидкости", rightHint: "кг/м³", explanation: "Положение плавающего ареометра зависит от плотности жидкости." },
  { id: "measuring-cylinder", left: "Мензурка", leftHint: "прибор", right: "Объём жидкости", rightHint: "м³ или мл", explanation: "Объём определяют по уровню жидкости и цене деления шкалы." },
  { id: "hygrometer", left: "Гигрометр", leftHint: "прибор", right: "Влажность воздуха", rightHint: "%", explanation: "Гигрометр измеряет влажность воздуха." },
  { id: "protractor", left: "Транспортир", leftHint: "прибор", right: "Плоский угол", rightHint: "°", explanation: "Транспортир сравнивает угол с угловой шкалой." },
  { id: "tachometer", left: "Тахометр", leftHint: "прибор", right: "Частота вращения", rightHint: "с⁻¹ или об/мин", explanation: "Тахометр показывает число оборотов за единицу времени." },
  { id: "luxmeter", left: "Люксметр", leftHint: "прибор", right: "Освещённость", rightHint: "лк", explanation: "Люксметр измеряет освещённость поверхности." },
];

export interface FormulaQuantity {
  symbol: string;
  name: string;
}

/**
 * Макет формулы:
 * `linear` — произведение в одну строку (порядок деталей важен только в `answers`);
 * `fraction` — заранее нарисованная дробная черта: числитель и знаменатель собираются отдельно;
 * `prefixed-fraction` — константа стоит перед дробью (закон Кулона, закон всемирного тяготения).
 */
export type FormulaLayout = "linear" | "fraction" | "prefixed-fraction";

interface FormulaBuilderBase {
  id: string;
  prompt: string;
  target: string;
  quantities: FormulaQuantity[];
  pieces: string[];
  hint: string;
  explanation: string;
}

export interface LinearFormulaTask extends FormulaBuilderBase {
  layout: "linear";
  /** Допустимые порядки деталей, включая знаки умножения. */
  answers: string[][];
}

export interface FractionFormulaTask extends FormulaBuilderBase {
  layout: "fraction" | "prefixed-fraction";
  /** Константа, нарисованная перед дробью: только для `prefixed-fraction`. */
  prefix?: string;
  /** Детали числителя; порядок множителей не важен. */
  numerator: string[];
  /** Детали знаменателя; порядок множителей не важен. */
  denominator: string[];
}

export type FormulaBuilderTask = LinearFormulaTask | FractionFormulaTask;

export const formulaBuilderTasks: FormulaBuilderTask[] = [
  {
    id: "speed",
    layout: "fraction",
    prompt: "Собери формулу скорости при равномерном движении",
    target: "v",
    quantities: [{ symbol: "s", name: "путь" }, { symbol: "t", name: "время" }, { symbol: "m", name: "масса" }],
    pieces: ["s", "t", "m"],
    numerator: ["s"],
    denominator: ["t"],
    hint: "Скорость показывает, какой путь тело проходит за единицу времени.",
    explanation: "Путь нужно разделить на время движения: v = s/t.",
  },
  {
    id: "density",
    layout: "fraction",
    prompt: "Собери формулу плотности вещества",
    target: "ρ",
    quantities: [{ symbol: "m", name: "масса" }, { symbol: "V", name: "объём" }, { symbol: "F", name: "сила" }],
    pieces: ["m", "V", "F"],
    numerator: ["m"],
    denominator: ["V"],
    hint: "Плотность показывает массу единицы объёма.",
    explanation: "Массу тела делят на его объём: ρ = m/V.",
  },
  {
    id: "pressure",
    layout: "fraction",
    prompt: "Собери формулу давления твёрдого тела",
    target: "p",
    quantities: [{ symbol: "F", name: "сила давления" }, { symbol: "S", name: "площадь" }, { symbol: "s", name: "путь" }],
    pieces: ["F", "S", "s"],
    numerator: ["F"],
    denominator: ["S"],
    hint: "Одна и та же сила создаёт меньшее давление на большей площади.",
    explanation: "Силу давления делят на площадь поверхности: p = F/S.",
  },
  {
    id: "work",
    layout: "linear",
    prompt: "Собери формулу механической работы для сонаправленных силы и перемещения",
    target: "A",
    quantities: [{ symbol: "F", name: "сила" }, { symbol: "s", name: "путь" }, { symbol: "t", name: "время" }],
    pieces: ["F", "·", "s", "t", "÷"],
    answers: [["F", "·", "s"], ["s", "·", "F"]],
    hint: "В этой модели работа увеличивается и с силой, и с пройденным путём.",
    explanation: "При сонаправленных силе и перемещении A = Fs.",
  },
  {
    id: "power",
    layout: "fraction",
    prompt: "Собери формулу мощности",
    target: "P",
    quantities: [{ symbol: "A", name: "работа" }, { symbol: "t", name: "время" }, { symbol: "F", name: "сила" }],
    pieces: ["A", "t", "F"],
    numerator: ["A"],
    denominator: ["t"],
    hint: "Мощность показывает работу, выполненную за единицу времени.",
    explanation: "Работу делят на время её выполнения: P = A/t.",
  },
  {
    id: "ohm-current",
    layout: "fraction",
    prompt: "Собери закон Ома для силы тока",
    target: "I",
    quantities: [{ symbol: "U", name: "напряжение" }, { symbol: "R", name: "сопротивление" }, { symbol: "q", name: "заряд" }],
    pieces: ["U", "R", "q"],
    numerator: ["U"],
    denominator: ["R"],
    hint: "При том же напряжении большее сопротивление уменьшает силу тока.",
    explanation: "Для участка цепи I = U/R.",
  },
  {
    id: "heating",
    layout: "linear",
    prompt: "Собери формулу количества теплоты при нагревании",
    target: "Q",
    quantities: [{ symbol: "c", name: "удельная теплоёмкость" }, { symbol: "m", name: "масса" }, { symbol: "ΔT", name: "изменение температуры" }, { symbol: "λ", name: "удельная теплота плавления" }],
    pieces: ["c", "·", "m", "·", "ΔT", "λ", "÷"],
    answers: [
      ["c", "·", "m", "·", "ΔT"],
      ["m", "·", "c", "·", "ΔT"],
      ["c", "·", "ΔT", "·", "m"],
      ["m", "·", "ΔT", "·", "c"],
      ["ΔT", "·", "c", "·", "m"],
      ["ΔT", "·", "m", "·", "c"],
    ],
    hint: "При нагревании без фазового перехода важны вещество, масса и изменение температуры.",
    explanation: "Количество теплоты равно Q = cmΔT.",
  },
  {
    id: "melting",
    layout: "linear",
    prompt: "Собери формулу количества теплоты при плавлении",
    target: "Q",
    quantities: [{ symbol: "λ", name: "удельная теплота плавления" }, { symbol: "m", name: "масса" }, { symbol: "c", name: "удельная теплоёмкость" }],
    pieces: ["λ", "·", "m", "c", "÷"],
    answers: [["λ", "·", "m"], ["m", "·", "λ"]],
    hint: "Температура чистого вещества во время плавления не изменяется.",
    explanation: "Для плавления массы m требуется Q = λm.",
  },
  {
    id: "hooke",
    layout: "linear",
    prompt: "Собери формулу модуля силы упругости",
    target: "Fупр",
    quantities: [{ symbol: "k", name: "жёсткость" }, { symbol: "Δl", name: "удлинение" }, { symbol: "m", name: "масса" }],
    pieces: ["k", "·", "Δl", "m", "÷"],
    answers: [["k", "·", "Δl"], ["Δl", "·", "k"]],
    hint: "В пределах применимости закона Гука сила растёт вместе с деформацией.",
    explanation: "Модуль силы упругости равен Fупр = kΔl.",
  },
  {
    id: "newton-acceleration",
    layout: "fraction",
    prompt: "Вырази ускорение из второго закона Ньютона",
    target: "a",
    quantities: [{ symbol: "Fрез", name: "равнодействующая" }, { symbol: "m", name: "масса" }, { symbol: "v", name: "скорость" }],
    pieces: ["Fрез", "m", "v"],
    numerator: ["Fрез"],
    denominator: ["m"],
    hint: "При одной и той же силе тело большей массы получает меньшее ускорение.",
    explanation: "Из Fрез = ma получаем a = Fрез/m.",
  },
  {
    id: "coulomb",
    layout: "prefixed-fraction",
    prompt: "Собери закон Кулона для модуля силы взаимодействия точечных зарядов",
    target: "F",
    prefix: "k",
    quantities: [{ symbol: "|q₁|, |q₂|", name: "модули зарядов" }, { symbol: "r", name: "расстояние между зарядами" }, { symbol: "k", name: "коэффициент пропорциональности" }],
    pieces: ["|q₁|", "|q₂|", "r²", "r"],
    numerator: ["|q₁|", "|q₂|"],
    denominator: ["r²"],
    hint: "Заряды в числителе усиливают взаимодействие, а расстояние в знаменателе ослабляет его — причём в квадрате.",
    explanation: "Сила прямо пропорциональна произведению модулей зарядов и обратно пропорциональна квадрату расстояния: F = k·|q₁||q₂|/r².",
  },
  {
    id: "gravitation",
    layout: "prefixed-fraction",
    prompt: "Собери закон всемирного тяготения",
    target: "F",
    prefix: "G",
    quantities: [{ symbol: "m₁, m₂", name: "массы тел" }, { symbol: "r", name: "расстояние между центрами" }, { symbol: "G", name: "гравитационная постоянная" }],
    pieces: ["m₁", "m₂", "r²", "r"],
    numerator: ["m₁", "m₂"],
    denominator: ["r²"],
    hint: "Тела притягиваются сильнее при больших массах и слабее при большем расстоянии — убывание идёт с квадратом расстояния.",
    explanation: "Сила притяжения пропорциональна произведению масс и обратно пропорциональна квадрату расстояния: F = G·m₁m₂/r².",
  },
];
