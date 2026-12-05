import type { AvatarConfig, AvatarSlot } from "../types/gamification.ts";

/** Как получить предмет: бесплатно, за Люмены или как награду за достижение. */
export type ItemAcquisition =
  | { kind: "free" }
  | { kind: "price"; lumens: number }
  | { kind: "streak"; days: number }
  | { kind: "node"; nodeId: string }
  /** Выдаётся за достижение из `src/data/achievements.ts`; за Люмены не продаётся. */
  | { kind: "achievement"; id: string };

export type ItemRarity = "common" | "rare" | "epic" | "legendary";

export interface AvatarItem {
  id: string;
  slot: AvatarSlot;
  name: string;
  rarity: ItemRarity;
  acquisition: ItemAcquisition;
  /** Для цветов: значение в формате `#rrggbb`. */
  color?: string;
  /** Для титулов: подпись под именем. */
  text?: string;
}

const free: ItemAcquisition = { kind: "free" };
const price = (lumens: number): ItemAcquisition => ({ kind: "price", lumens });
const battleReward = (id: string): ItemAcquisition => ({ kind: "achievement", id });

export const avatarSlotLabels: Record<AvatarSlot, string> = {
  headShape: "Форма головы",
  skinTone: "Цвет кожи",
  hairStyle: "Причёска",
  hairColor: "Цвет волос",
  eyes: "Глаза",
  nose: "Нос",
  mouth: "Рот",
  face: "Детали лица",
  eyewear: "Очки",
  headwear: "Головной убор",
  outfit: "Одежда",
  background: "Фон",
  frame: "Рамка",
  companion: "Спутник",
  titleId: "Титул",
};

/** Порядок разделов редактора: сначала лицо, потом образ, потом оформление. */
export const avatarSlotOrder: AvatarSlot[] = [
  "headShape", "skinTone", "hairStyle", "hairColor", "eyes", "nose", "mouth", "face",
  "eyewear", "headwear", "outfit", "background", "frame", "companion", "titleId",
];

export const avatarItems: AvatarItem[] = [
  // Форма головы: круг — добряки и дети, овал, квадрат с тяжёлой челюстью, груша
  { id: "head-round", slot: "headShape", name: "Круглая", rarity: "common", acquisition: free },
  { id: "head-oval", slot: "headShape", name: "Овальная", rarity: "common", acquisition: free },
  { id: "head-square", slot: "headShape", name: "Квадратная", rarity: "common", acquisition: free },
  { id: "head-pear", slot: "headShape", name: "Грушей", rarity: "common", acquisition: free },

  // Цвет кожи: тёплые приглушённые тона
  { id: "skin-1", slot: "skinTone", name: "Светлая", rarity: "common", acquisition: free, color: "#fbdcb8" },
  { id: "skin-2", slot: "skinTone", name: "Персиковая", rarity: "common", acquisition: free, color: "#f3c08e" },
  { id: "skin-3", slot: "skinTone", name: "Тёплая", rarity: "common", acquisition: free, color: "#dc9c66" },
  { id: "skin-4", slot: "skinTone", name: "Медовая", rarity: "common", acquisition: free, color: "#b8784a" },
  { id: "skin-5", slot: "skinTone", name: "Каштановая", rarity: "common", acquisition: free, color: "#8c5733" },
  { id: "skin-6", slot: "skinTone", name: "Тёмная", rarity: "common", acquisition: free, color: "#623c22" },

  // Причёска: монолитные массы с 2–3 крупными прядями
  { id: "hair-short", slot: "hairStyle", name: "Растрёпанная чёлка", rarity: "common", acquisition: free },
  { id: "hair-part", slot: "hairStyle", name: "Строгий пробор", rarity: "common", acquisition: free },
  { id: "hair-buzz", slot: "hairStyle", name: "Ёжик", rarity: "common", acquisition: free },
  { id: "hair-bob", slot: "hairStyle", name: "Каре", rarity: "common", acquisition: free },
  { id: "hair-long", slot: "hairStyle", name: "Волнистые волосы", rarity: "common", acquisition: free },
  { id: "hair-curly", slot: "hairStyle", name: "Пышная копна", rarity: "common", acquisition: free },
  { id: "hair-bun", slot: "hairStyle", name: "Пучок", rarity: "common", acquisition: free },
  { id: "hair-spiky", slot: "hairStyle", name: "Шипы безумного учёного", rarity: "common", acquisition: free },
  { id: "hair-bald", slot: "hairStyle", name: "Лысина с пучками", rarity: "common", acquisition: free },

  // Цвет волос: осенне-лесная гамма + пара ярких акцентов
  { id: "hc-black", slot: "hairColor", name: "Угольный", rarity: "common", acquisition: free, color: "#2b2430" },
  { id: "hc-brown", slot: "hairColor", name: "Каштановый", rarity: "common", acquisition: free, color: "#6a4024" },
  { id: "hc-blond", slot: "hairColor", name: "Золотистый", rarity: "common", acquisition: free, color: "#e6b44c" },
  { id: "hc-red", slot: "hairColor", name: "Рыжий", rarity: "common", acquisition: free, color: "#c4501f" },
  { id: "hc-blue", slot: "hairColor", name: "Голубой", rarity: "common", acquisition: free, color: "#5fa3c9" },
  { id: "hc-pink", slot: "hairColor", name: "Малиновый", rarity: "common", acquisition: free, color: "#d4547e" },
  { id: "hc-mint", slot: "hairColor", name: "Бирюзовый", rarity: "common", acquisition: free, color: "#3fb5a0" },
  { id: "hc-white", slot: "hairColor", name: "Седой", rarity: "common", acquisition: free, color: "#d3d0c8" },

  // Глаза: крупные белки вплотную, мелкие зрачки без бликов
  { id: "eyes-dots", slot: "eyes", name: "Классические", rarity: "common", acquisition: free },
  { id: "eyes-bright", slot: "eyes", name: "Восторг", rarity: "common", acquisition: free },
  { id: "eyes-happy", slot: "eyes", name: "Улыбчивые", rarity: "common", acquisition: free },
  { id: "eyes-tired", slot: "eyes", name: "Скептик", rarity: "common", acquisition: free },
  { id: "eyes-wide", slot: "eyes", name: "Шок", rarity: "common", acquisition: free },
  { id: "eyes-spiral", slot: "eyes", name: "Спирали", rarity: "rare", acquisition: price(50) },

  // Нос: отдельный выразительный элемент, чуть краснее кожи
  { id: "nose-button", slot: "nose", name: "Кнопка", rarity: "common", acquisition: free },
  { id: "nose-potato", slot: "nose", name: "Картошка", rarity: "common", acquisition: free },
  { id: "nose-pointy", slot: "nose", name: "Острый", rarity: "common", acquisition: free },
  { id: "nose-hook", slot: "nose", name: "Крючок", rarity: "common", acquisition: free },

  // Рот: линия или сплошная полоса зубов
  { id: "mouth-smile", slot: "mouth", name: "Улыбка", rarity: "common", acquisition: free },
  { id: "mouth-grin", slot: "mouth", name: "Широкая улыбка", rarity: "common", acquisition: free },
  { id: "mouth-smirk", slot: "mouth", name: "Ухмылка", rarity: "common", acquisition: free },
  { id: "mouth-open", slot: "mouth", name: "Удивление", rarity: "common", acquisition: free },
  { id: "mouth-zigzag", slot: "mouth", name: "Зигзаг", rarity: "common", acquisition: free },

  // Детали лица
  { id: "face-none", slot: "face", name: "Чистое лицо", rarity: "common", acquisition: free },
  { id: "face-freckles", slot: "face", name: "Веснушки", rarity: "common", acquisition: free },
  { id: "face-braces", slot: "face", name: "Брекеты", rarity: "common", acquisition: price(20) },
  { id: "face-bandaid", slot: "face", name: "Пластырь", rarity: "common", acquisition: price(20) },

  // Очки: крупная толстая оправа
  { id: "eyewear-none", slot: "eyewear", name: "Без очков", rarity: "common", acquisition: free },
  { id: "eyewear-round", slot: "eyewear", name: "Круглые очки", rarity: "common", acquisition: price(30) },
  { id: "eyewear-square", slot: "eyewear", name: "Квадратные очки", rarity: "common", acquisition: price(30) },
  { id: "eyewear-goggles", slot: "eyewear", name: "Лабораторные очки", rarity: "rare", acquisition: price(60) },
  { id: "eyewear-shades", slot: "eyewear", name: "Тёмные очки", rarity: "epic", acquisition: price(120) },

  // Головные уборы: сильнее всего меняют силуэт
  { id: "hat-none", slot: "headwear", name: "Без головного убора", rarity: "common", acquisition: free },
  { id: "hat-headband", slot: "headwear", name: "Ободок", rarity: "common", acquisition: price(30) },
  { id: "hat-cap", slot: "headwear", name: "Кепка с эмблемой", rarity: "common", acquisition: price(40) },
  { id: "hat-ushanka", slot: "headwear", name: "Ушанка", rarity: "common", acquisition: price(60) },
  { id: "hat-fez", slot: "headwear", name: "Феска", rarity: "rare", acquisition: price(70) },
  { id: "hat-halo", slot: "headwear", name: "Нимб из силовых линий", rarity: "legendary", acquisition: battleReward("battle-wins-100") },

  // Одежда: мешковатые силуэты, один крупный читаемый узор
  { id: "outfit-tee", slot: "outfit", name: "Футболка с атомом", rarity: "common", acquisition: free },
  { id: "outfit-flannel", slot: "outfit", name: "Рубашка лесоруба", rarity: "common", acquisition: price(40) },
  { id: "outfit-sweater", slot: "outfit", name: "Свитер с молнией", rarity: "common", acquisition: price(40) },
  { id: "outfit-vest", slot: "outfit", name: "Жилетка", rarity: "common", acquisition: price(50) },
  { id: "outfit-labcoat", slot: "outfit", name: "Лабораторный халат", rarity: "rare", acquisition: price(80) },
  { id: "outfit-suit", slot: "outfit", name: "Строгий костюм", rarity: "rare", acquisition: price(90) },
  { id: "outfit-formula", slot: "outfit", name: "Футболка с формулой", rarity: "rare", acquisition: price(100) },
  { id: "outfit-explorer", slot: "outfit", name: "Куртка исследователя", rarity: "epic", acquisition: price(150) },
  { id: "outfit-docent", slot: "outfit", name: "Мантия доцента", rarity: "legendary", acquisition: battleReward("battle-wins-50") },

  // Фоны: тёплый лес, доски лесной хижины, страница дневника, круговой орнамент
  { id: "bg-forest", slot: "background", name: "Хвойный лес", rarity: "common", acquisition: free },
  { id: "bg-shack", slot: "background", name: "Стена лесной хижины", rarity: "common", acquisition: price(30) },
  { id: "bg-grid", slot: "background", name: "Страница дневника", rarity: "common", acquisition: price(30) },
  { id: "bg-sunset", slot: "background", name: "Закат над лесом", rarity: "common", acquisition: price(40) },
  { id: "bg-night", slot: "background", name: "Ночной лес", rarity: "rare", acquisition: price(60) },
  { id: "bg-cipher", slot: "background", name: "Круг загадок", rarity: "epic", acquisition: price(90) },
  { id: "bg-aurora", slot: "background", name: "Северное сияние", rarity: "legendary", acquisition: { kind: "streak", days: 14 } },
  { id: "bg-storm", slot: "background", name: "Гроза над лесом", rarity: "epic", acquisition: battleReward("battle-wins-10") },
  { id: "bg-prism", slot: "background", name: "Призма", rarity: "legendary", acquisition: battleReward("battle-wins-50") },
  { id: "bg-horizon", slot: "background", name: "Горизонт событий", rarity: "legendary", acquisition: battleReward("battle-wins-200") },

  // Рамки
  { id: "frame-none", slot: "frame", name: "Без рамки", rarity: "common", acquisition: free },
  { id: "frame-wood", slot: "frame", name: "Деревянная рамка", rarity: "common", acquisition: price(40) },
  { id: "frame-plasma", slot: "frame", name: "Плазма", rarity: "epic", acquisition: price(120) },
  { id: "frame-tesla", slot: "frame", name: "Разряд", rarity: "epic", acquisition: price(200) },
  { id: "frame-orbit", slot: "frame", name: "Орбита механика", rarity: "legendary", acquisition: { kind: "node", nodeId: "boss-mechanics" } },
  { id: "frame-gold", slot: "frame", name: "Золотая серия", rarity: "legendary", acquisition: { kind: "streak", days: 30 } },
  { id: "frame-victory-arc", slot: "frame", name: "Разряд победителя", rarity: "epic", acquisition: battleReward("battle-wins-10") },
  { id: "frame-chain", slot: "frame", name: "Цепная реакция", rarity: "legendary", acquisition: battleReward("battle-wins-100") },

  // Спутники
  { id: "companion-none", slot: "companion", name: "Без спутника", rarity: "common", acquisition: free },
  { id: "companion-flashlight", slot: "companion", name: "Фонарик", rarity: "common", acquisition: price(40) },
  { id: "companion-atom", slot: "companion", name: "Атом", rarity: "common", acquisition: price(60) },
  { id: "companion-walkie", slot: "companion", name: "Рация", rarity: "rare", acquisition: price(80) },
  { id: "companion-diary", slot: "companion", name: "Дневник", rarity: "rare", acquisition: price(100) },
  { id: "companion-drone", slot: "companion", name: "Дрон-лаборант", rarity: "rare", acquisition: price(100) },
  { id: "companion-cat", slot: "companion", name: "Кот Шрёдингера", rarity: "epic", acquisition: price(150) },
  { id: "companion-cradle", slot: "companion", name: "Колыбель Ньютона", rarity: "epic", acquisition: battleReward("battle-wins-25") },
  { id: "companion-blackhole", slot: "companion", name: "Чёрная дыра на поводке", rarity: "legendary", acquisition: battleReward("battle-wins-200") },

  // Титулы
  { id: "title-newbie", slot: "titleId", name: "Новичок лаборатории", rarity: "common", acquisition: free, text: "Новичок лаборатории" },
  { id: "title-vector", slot: "titleId", name: "Векторный ум", rarity: "common", acquisition: { kind: "node", nodeId: "math" }, text: "Векторный ум" },
  { id: "title-si", slot: "titleId", name: "Считаю в СИ", rarity: "common", acquisition: { kind: "node", nodeId: "si" }, text: "Считаю в СИ" },
  { id: "title-friction", slot: "titleId", name: "Укротитель трения", rarity: "rare", acquisition: { kind: "node", nodeId: "friction" }, text: "Укротитель трения" },
  { id: "title-ohm", slot: "titleId", name: "Повелитель Ома", rarity: "rare", acquisition: { kind: "node", nodeId: "electric-circuit" }, text: "Повелитель Ома" },
  { id: "title-energy", slot: "titleId", name: "Без потерь энергии", rarity: "epic", acquisition: { kind: "node", nodeId: "boss-thermal" }, text: "Без потерь энергии" },
  { id: "title-streak7", slot: "titleId", name: "Неделя без пропусков", rarity: "rare", acquisition: { kind: "streak", days: 7 }, text: "Неделя без пропусков" },
  { id: "title-streak30", slot: "titleId", name: "Железная серия", rarity: "legendary", acquisition: { kind: "streak", days: 30 }, text: "Железная серия" },
  { id: "title-curious", slot: "titleId", name: "Любопытный экспериментатор", rarity: "common", acquisition: price(50), text: "Любопытный экспериментатор" },
  { id: "title-pro", slot: "titleId", name: "Физик в деле", rarity: "rare", acquisition: price(100), text: "Физик в деле" },
  // Награды «Борьбы умов» (см. `src/data/achievements.ts`).
  { id: "title-battle-spark", slot: "titleId", name: "Первая искра", rarity: "rare", acquisition: battleReward("battle-wins-1"), text: "Первая искра" },
  { id: "title-battle-charged", slot: "titleId", name: "Заряженный", rarity: "rare", acquisition: battleReward("battle-wins-10"), text: "Заряженный" },
  { id: "title-battle-impulse", slot: "titleId", name: "Импульс не теряется", rarity: "epic", acquisition: battleReward("battle-wins-25"), text: "Импульс не теряется" },
  { id: "title-battle-spectrum", slot: "titleId", name: "Белый свет разложен", rarity: "legendary", acquisition: battleReward("battle-wins-50"), text: "Белый свет разложен" },
  { id: "title-battle-critical", slot: "titleId", name: "Критическая масса", rarity: "legendary", acquisition: battleReward("battle-wins-100"), text: "Критическая масса" },
  { id: "title-battle-nobel", slot: "titleId", name: "Нобелевский лауреат (в душе)", rarity: "legendary", acquisition: battleReward("battle-wins-200"), text: "Нобелевский лауреат (в душе)" },
  { id: "title-battle-perfect", slot: "titleId", name: "Безупречный раунд", rarity: "rare", acquisition: battleReward("battle-perfect-round"), text: "Безупречный раунд" },
  { id: "title-battle-early", slot: "titleId", name: "Не догонишь!", rarity: "rare", acquisition: battleReward("battle-early-win"), text: "Не догонишь!" },
  { id: "title-battle-extra", slot: "titleId", name: "Хладнокровие", rarity: "rare", acquisition: battleReward("battle-extra-win"), text: "Хладнокровие" },
];

export const avatarItemById = new Map(avatarItems.map((item) => [item.id, item]));

export const defaultAvatar: AvatarConfig = {
  headShape: "head-round",
  skinTone: "skin-2",
  hairStyle: "hair-short",
  hairColor: "hc-brown",
  eyes: "eyes-dots",
  nose: "nose-button",
  mouth: "mouth-smile",
  face: "face-none",
  eyewear: "eyewear-none",
  headwear: "hat-none",
  outfit: "outfit-tee",
  background: "bg-forest",
  frame: "frame-none",
  companion: "companion-none",
  titleId: "title-newbie",
};

export function itemsForSlot(slot: AvatarSlot): AvatarItem[] {
  return avatarItems.filter((item) => item.slot === slot);
}

export const rarityLabels: Record<ItemRarity, string> = {
  common: "Обычный",
  rare: "Редкий",
  epic: "Эпический",
  legendary: "Легендарный",
};

export const STREAK_FREEZE_PRICE = 40;
export const STREAK_FREEZE_MAX = 2;
