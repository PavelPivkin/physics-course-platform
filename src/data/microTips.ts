/**
 * Микрокарточки учебной паузы: одно законченное утверждение или определение.
 * Показ не считается попыткой и не влияет на освоение навыка.
 */
export interface MicroTip {
  tipId: string;
  text: string;
  /** Узлы карты Интенсива, к которым относится карточка. */
  nodeIds: string[];
  /** Слаги тем из каталога теории. */
  topicIds: string[];
  skillIds: string[];
}

export const microTips: MicroTip[] = [
  { tipId: "tip-math-vector-sum", text: "Силы, направленные вдоль одной прямой в противоположные стороны, вычитаются: равнодействующая равна разности модулей.", nodeIds: ["math", "forces"], topicIds: ["math-foundations"], skillIds: ["math.slozhenie-vektorov"] },
  { tipId: "tip-math-express", text: "Чтобы выразить величину из формулы, одно и то же действие выполняют с обеими частями равенства.", nodeIds: ["math"], topicIds: ["math-foundations"], skillIds: ["math.vyrazhenie-formul"] },
  { tipId: "tip-math-standard-form", text: "Стандартный вид числа — произведение числа от 1 до 10 на степень десяти: 3000 = 3·10³.", nodeIds: ["math", "si"], topicIds: ["math-foundations"], skillIds: ["math.standartnyy-vid"] },
  { tipId: "tip-si-prefixes", text: "Приставка «кило» означает 10³, «милли» — 10⁻³, «санти» — 10⁻², «мега» — 10⁶.", nodeIds: ["si"], topicIds: ["si-units"], skillIds: ["si.perevod-v-si"] },
  { tipId: "tip-si-area", text: "В одном квадратном метре 10 000 квадратных сантиметров, потому что площадь меняется в квадрат раз.", nodeIds: ["si"], topicIds: ["si-units"], skillIds: ["si.ploschad-i-obem"] },
  { tipId: "tip-basics-mass", text: "Масса — мера инертности тела: чем она больше, тем труднее изменить скорость тела.", nodeIds: ["basics", "forces"], topicIds: ["physics-basics"], skillIds: ["basics.razlichat-ponyatiya"] },
  { tipId: "tip-basics-vector", text: "Сила, скорость и перемещение — векторные величины: у них есть значение и направление.", nodeIds: ["basics", "motion"], topicIds: ["physics-basics"], skillIds: ["basics.vektornye-i-skalyarnye-velichiny"] },
  { tipId: "tip-basics-work", text: "Механическая работа силы равна произведению силы на перемещение вдоль этой силы и измеряется в джоулях.", nodeIds: ["basics"], topicIds: ["physics-basics"], skillIds: ["basics.mehanicheskaya-rabota"] },
  { tipId: "tip-motion-uniform", text: "При равномерном движении тело проходит равные пути за любые равные промежутки времени.", nodeIds: ["motion"], topicIds: ["motion"], skillIds: [] },
  { tipId: "tip-motion-graph", text: "На графике координаты от времени наклон линии показывает скорость тела.", nodeIds: ["motion"], topicIds: ["motion"], skillIds: [] },
  { tipId: "tip-forces-newton1", text: "Если равнодействующая сил равна нулю, тело сохраняет скорость: покоится или движется равномерно и прямолинейно.", nodeIds: ["forces"], topicIds: ["forces"], skillIds: [] },
  { tipId: "tip-forces-newton2", text: "Ускорение тела прямо пропорционально равнодействующей силе и обратно пропорционально его массе.", nodeIds: ["forces", "friction"], topicIds: ["forces"], skillIds: [] },
  { tipId: "tip-forces-newton3", text: "Силы действия и противодействия равны по модулю, противоположны по направлению и приложены к разным телам.", nodeIds: ["forces"], topicIds: ["forces"], skillIds: [] },
  { tipId: "tip-friction-direction", text: "Сила трения скольжения направлена вдоль поверхности соприкосновения и противоположна движению тела относительно этой поверхности.", nodeIds: ["friction"], topicIds: ["friction"], skillIds: [] },
  { tipId: "tip-friction-area", text: "В школьной модели сила трения скольжения не зависит от площади соприкосновения тел, а зависит от силы реакции опоры и свойств поверхностей.", nodeIds: ["friction"], topicIds: ["friction"], skillIds: [] },
  { tipId: "tip-thermal-radiation", text: "Излучение — единственный вид теплопередачи, возможный в вакууме.", nodeIds: ["thermal-processes"], topicIds: ["thermal-processes"], skillIds: [] },
  { tipId: "tip-thermal-direction", text: "Теплота сама переходит от более нагретого тела к менее нагретому, пока температуры не выровняются.", nodeIds: ["thermal-processes"], topicIds: ["thermal-processes"], skillIds: [] },
  { tipId: "tip-thermal-capacity", text: "Удельная теплоёмкость вещества показывает, сколько теплоты нужно, чтобы нагреть 1 кг этого вещества на 1 °C.", nodeIds: ["thermal-processes"], topicIds: ["thermal-processes"], skillIds: [] },
  { tipId: "tip-phase-evaporation", text: "Испарение идёт быстрее при большей площади поверхности и более высокой температуре жидкости.", nodeIds: ["phase"], topicIds: ["phase-transitions-humidity-boiling"], skillIds: [] },
  { tipId: "tip-phase-boiling", text: "Во время кипения температура жидкости не меняется, хотя теплота продолжает поступать.", nodeIds: ["phase"], topicIds: ["phase-transitions-humidity-boiling"], skillIds: [] },
  { tipId: "tip-phase-pressure", text: "Температура кипения жидкости растёт при увеличении внешнего давления.", nodeIds: ["phase"], topicIds: ["phase-transitions-humidity-boiling"], skillIds: [] },
  { tipId: "tip-circuit-series", text: "При последовательном соединении сила тока одинакова во всех участках, а общее напряжение равно сумме напряжений.", nodeIds: ["electric-circuit"], topicIds: ["electric-circuit"], skillIds: [] },
  { tipId: "tip-circuit-parallel", text: "При параллельном соединении напряжение на всех ветвях одинаково, а общий ток равен сумме токов в ветвях.", nodeIds: ["electric-circuit"], topicIds: ["electric-circuit"], skillIds: [] },
  { tipId: "tip-circuit-ohm", text: "Сила тока на участке цепи прямо пропорциональна напряжению и обратно пропорциональна сопротивлению: I = U / R.", nodeIds: ["electric-circuit"], topicIds: ["electric-circuit"], skillIds: [] },
  { tipId: "tip-optics-lens", text: "Собирающая линза после преломления направляет параллельные лучи в одну точку — фокус.", nodeIds: ["optics"], topicIds: ["light-and-lenses"], skillIds: [] },
  { tipId: "tip-optics-reflection", text: "Угол падения луча равен углу отражения: оба отсчитываются от перпендикуляра к поверхности.", nodeIds: ["optics"], topicIds: ["light-and-lenses"], skillIds: [] },
  { tipId: "tip-general-units", text: "Перед расчётом переведите все величины в СИ: так единицы в формуле сойдутся сами.", nodeIds: ["math", "si"], topicIds: ["si-units"], skillIds: [] },
];

/** Если в банке нет карточки по теме, подойдёт любая: пауза остаётся полезной. */
export const microTipById = new Map(microTips.map((tip) => [tip.tipId, tip]));
