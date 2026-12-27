export type UnitSuggestion = { symbol: string; name: string };

export const COMMON_PHYSICS_UNITS: readonly UnitSuggestion[] = [
  { symbol: "кг", name: "килограмм" }, { symbol: "г", name: "грамм" }, { symbol: "мг", name: "миллиграмм" }, { symbol: "мкг", name: "микрограмм" }, { symbol: "нг", name: "нанограмм" }, { symbol: "т", name: "тонна" },
  { symbol: "тыс. км", name: "тысяча километров" }, { symbol: "км", name: "километр" }, { symbol: "м", name: "метр" }, { symbol: "дм", name: "дециметр" }, { symbol: "см", name: "сантиметр" }, { symbol: "мм", name: "миллиметр" }, { symbol: "мкм", name: "микрометр" }, { symbol: "нм", name: "нанометр" },
  { symbol: "с", name: "секунда" }, { symbol: "мс", name: "миллисекунда" }, { symbol: "мкс", name: "микросекунда" }, { symbol: "нс", name: "наносекунда" }, { symbol: "мин", name: "минута" }, { symbol: "ч", name: "час" },
  { symbol: "м/с", name: "метр в секунду" }, { symbol: "км/ч", name: "километр в час" }, { symbol: "см/с", name: "сантиметр в секунду" }, { symbol: "м/с²", name: "метр в секунду в квадрате" },
  { symbol: "Н", name: "ньютон" }, { symbol: "мН", name: "миллиньютон" }, { symbol: "мкН", name: "микроньютон" }, { symbol: "кН", name: "килоньютон" }, { symbol: "МН", name: "меганьютон" },
  { symbol: "Н/м", name: "ньютон на метр" }, { symbol: "Н/кг", name: "ньютон на килограмм" },
  { symbol: "Дж", name: "джоуль" }, { symbol: "мДж", name: "миллиджоуль" }, { symbol: "кДж", name: "килоджоуль" }, { symbol: "МДж", name: "мегаджоуль" },
  { symbol: "Вт", name: "ватт" }, { symbol: "мВт", name: "милливатт" }, { symbol: "кВт", name: "киловатт" }, { symbol: "МВт", name: "мегаватт" },
  { symbol: "Па", name: "паскаль" }, { symbol: "гПа", name: "гектопаскаль" }, { symbol: "кПа", name: "килопаскаль" }, { symbol: "МПа", name: "мегапаскаль" }, { symbol: "ГПа", name: "гигапаскаль" },
  { symbol: "Гц", name: "герц" }, { symbol: "кГц", name: "килогерц" }, { symbol: "МГц", name: "мегагерц" }, { symbol: "ГГц", name: "гигагерц" },
  { symbol: "А", name: "ампер" }, { symbol: "мА", name: "миллиампер" }, { symbol: "мкА", name: "микроампер" }, { symbol: "нА", name: "наноампер" },
  { symbol: "В", name: "вольт" }, { symbol: "мВ", name: "милливольт" }, { symbol: "кВ", name: "киловольт" }, { symbol: "МВ", name: "мегавольт" },
  { symbol: "Ом", name: "ом" }, { symbol: "мОм", name: "миллиом" }, { symbol: "кОм", name: "килоом" }, { symbol: "МОм", name: "мегаом" },
  { symbol: "Кл", name: "кулон" }, { symbol: "мКл", name: "милликулон" }, { symbol: "мкКл", name: "микрокулон" }, { symbol: "нКл", name: "нанокулон" },
  { symbol: "Ф", name: "фарад" }, { symbol: "мкФ", name: "микрофарад" }, { symbol: "нФ", name: "нанофарад" }, { symbol: "пФ", name: "пикофарад" },
  { symbol: "Гн", name: "генри" }, { symbol: "мГн", name: "миллигенри" }, { symbol: "мкГн", name: "микрогенри" },
  { symbol: "К", name: "кельвин" }, { symbol: "°C", name: "градус Цельсия" },
  { symbol: "м³", name: "кубический метр" }, { symbol: "дм³", name: "кубический дециметр" }, { symbol: "см³", name: "кубический сантиметр" }, { symbol: "мм³", name: "кубический миллиметр" }, { symbol: "л", name: "литр" }, { symbol: "мл", name: "миллилитр" }, { symbol: "мкл", name: "микролитр" },
  { symbol: "кг/м³", name: "килограмм на кубический метр" }, { symbol: "г/см³", name: "грамм на кубический сантиметр" }, { symbol: "Дж/(кг·°C)", name: "удельная теплоёмкость" }, { symbol: "дптр", name: "диоптрия" },
];

export function filterUnitSuggestions(query: string, limit = 8) {
  const raw = query.trim();
  const normalized = normalize(query);
  if (!normalized) return [];
  return COMMON_PHYSICS_UNITS
    .map((unit) => ({ unit, symbol: normalize(unit.symbol), name: normalize(unit.name) }))
    .filter(({ symbol, name }) => symbol.includes(normalized) || name.includes(normalized))
    .sort((a, b) => Number(!a.unit.symbol.startsWith(raw)) - Number(!b.unit.symbol.startsWith(raw))
      || Number(!a.symbol.startsWith(normalized)) - Number(!b.symbol.startsWith(normalized))
      || a.symbol.length - b.symbol.length)
    .slice(0, Math.max(1, limit))
    .map(({ unit }) => unit);
}

/** Н/кг и м/с² — одна и та же единица ускорения. */
export function unitsEqual(left: string, right: string) {
  return canonicalUnit(left) === canonicalUnit(right);
}

function canonicalUnit(value: string) {
  const unit = normalize(value).replace(/²/g, "2").replace(/\^2/g, "2");
  if (unit === "н/кг" || unit === "n/kg") return "м/с2";
  return unit;
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase("ru-RU").replace(/µ/g, "мк").replace(/\s+/g, "");
}
