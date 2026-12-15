import { momentumSkaterRecoilTask, variant11Task21 } from "../../data/boardTasks.ts";
import type { BoardObject } from "./model.ts";
import { defaultTaskSolutionLayout, normalizeTaskSolutionData } from "./task-solution-model.ts";

const DEMO_LABEL = "Импульс · бросок и откат";

export function createGuidedMomentumSkaterTask(idFactory: () => string, variant: "analog" | "variant11" = "analog"): BoardObject[] {
  const original = variant === "variant11";
  const task = original ? variant11Task21 : momentumSkaterRecoilTask;
  const mass = original ? 60 : 48;
  const distance = original ? 1.6 : 2.5;
  const recoilSpeed = original ? "0{,}8" : "1";
  const projectile = original ? "предмет" : "рюкзак";
  const projectileGenitive = original ? "предмета" : "рюкзака";
  const cardHeight = original ? 320 : 190;
  const taskCardId = idFactory();
  const templateId = idFactory();
  const skaterMassId = idFactory();
  const bagMassId = idFactory();
  const distanceId = idFactory();
  const frictionId = idFactory();
  const gravityId = idFactory();
  const solution = normalizeTaskSolutionData({
    mode: "guided",
    siMode: "decimal",
    diagramHeight: 250,
    givenRows: [
      { id: skaterMassId, symbol: "M", value: "", unit: "" },
      { id: bagMassId, symbol: "m", value: "", unit: "" },
      { id: distanceId, symbol: "s", value: "", unit: "" },
      { id: frictionId, symbol: "\\mu", value: "", unit: "" },
      { id: gravityId, symbol: "g", value: "", unit: "" },
    ],
    findRows: [{ id: idFactory(), symbol: "v" }],
    siRows: [],
    hints: [
      "Разделите движение на два этапа: короткий бросок и последующее торможение конькобежца.",
      "На этапе торможения модуль ускорения равен отношению силы трения к массе конькобежца.",
      "Используйте тормозной путь, чтобы найти скорость отката сразу после броска.",
      `Для короткого времени броска выберите систему «конькобежец + ${projectile}». Начальный импульс равен нулю; внешним импульсом трения за это время пренебрегаем.`,
      `Направьте ось в сторону полёта ${projectileGenitive}. Проекция скорости конькобежца отрицательна. Масса конькобежца дана без предмета; механическая энергия при броске не сохраняется.`,
    ],
    blocks: [
      { id: "friction", kind: "formula", content: "F_{\\text{тр}}=\\mu Mg" },
      { id: "acceleration", kind: "formula", content: "a=\\frac{F_{\\text{тр}}}{M}=\\mu g" },
      { id: "kinematics", kind: "formula", content: "0=u^2-2as" },
      { id: "recoil-speed", kind: "formula", content: `u=\\sqrt{2\\mu gs}=${recoilSpeed}\\,\\text{м/с}` },
      { id: "momentum-vector", kind: "formula", content: "M\\vec u+m\\vec v=\\vec 0" },
      { id: "momentum-projection", kind: "formula", content: "0=mv-Mu" },
      { id: "solve", kind: "formula", content: "v=\\frac{Mu}{m}" },
      { id: "substitution", kind: "formula", content: `v=\\frac{${mass}\\,\\text{кг}\\cdot${recoilSpeed}\\,\\text{м/с}}{3\\,\\text{кг}}` },
      { id: "energy-decoy", kind: "formula", content: "\\frac{Mv^2}{2}=\\frac{mu^2}{2}" },
      { id: "average-decoy", kind: "formula", content: "v=\\frac{s}{t}" },
    ],
    solutionSteps: [
      { id: "split", prompt: "Система отсчёта связана со льдом. Сначала рассмотрим торможение после броска, затем сам бросок. Модули скоростей конькобежца и предмета сразу после броска обозначим $u$ и $v$, модуль ускорения торможения — $a$." },
      { id: "friction", prompt: "Во время отката по вертикали силы скомпенсированы: $N=Mg$. Поэтому сила трения равна:", expectedBlockId: "friction" },
      { id: "acceleration", prompt: "Найдём модуль ускорения при торможении:", expectedBlockId: "acceleration" },
      { id: "kinematics", prompt: "Свяжем скорость отката сразу после броска с тормозным путём:", expectedBlockId: "kinematics" },
      { id: "recoil-speed", prompt: "Выразим и вычислим скорость отката:", expectedBlockId: "recoil-speed" },
      { id: "momentum-law", prompt: "За короткое время броска импульсом трения пренебрегаем, вертикальные силы скомпенсированы. Начальный импульс системы равен нулю:", expectedBlockId: "momentum-vector" },
      { id: "projection", prompt: `Направим ось $Ox$ в сторону полёта ${projectileGenitive} и запишем проекции:`, expectedBlockId: "momentum-projection" },
      { id: "solve", prompt: `Выразим скорость ${projectileGenitive} относительно льда:`, expectedBlockId: "solve" },
      { id: "values", prompt: "Подставим найденную скорость отката и массы:", expectedBlockId: "substitution" },
    ],
    assembledBlockIds: [],
    answer: { value: "", unit: "" },
    expected: {
      given: [
        { symbol: "M", value: String(mass), unit: "кг", siValue: mass, siUnit: "кг" },
        { symbol: "m", value: "3", unit: "кг", siValue: 3, siUnit: "кг" },
        { symbol: "s", value: String(distance).replace(".", ","), unit: "м", siValue: distance, siUnit: "м" },
        { symbol: "\\mu", value: "0,02", unit: "", siValue: .02, siUnit: "" },
        { symbol: "g", value: "10", unit: "Н/кг", siValue: 10, siUnit: "Н/кг" },
      ],
      find: ["v"],
      solutionBlockIds: ["friction", "acceleration", "kinematics", "recoil-speed", "momentum-vector", "momentum-projection", "solve", "substitution"],
      answer: { value: "16", unit: "м/с" },
    },
  });

  return [
    {
      id: taskCardId,
      kind: "task-card",
      color: "#ffffff",
      label: task.title,
      text: task.statement,
      x: 760,
      y: 130 - cardHeight / 2,
      w: 1080,
      h: cardHeight,
    },
    {
      id: templateId,
      kind: "solution-template",
      color: "#ffffff",
      label: DEMO_LABEL,
      parentId: taskCardId,
      x: 760,
      y: 470,
      w: 1080,
      h: 680,
      solution,
      solutionLayout: defaultTaskSolutionLayout(),
    },
    ...createMomentumDiagram(templateId, idFactory, mass, projectile),
  ];
}

function createMomentumDiagram(templateId: string, idFactory: () => string, mass: number, projectile: string): BoardObject[] {
  const frameId = idFactory();
  const skaterId = idFactory();
  const bagId = idFactory();
  return [
    { id: frameId, kind: "frame", color: "#639bf2", label: "Сразу после броска", x: 1010, y: 275, w: 540, h: 280, parentId: templateId, gravityEnabled: false },
    { id: idFactory(), kind: "axes", color: "#ffffff", x: 805, y: 220, w: 130, h: 110, parentId: frameId },
    { id: idFactory(), kind: "surface", color: "#ffffff", label: "лёд", x: 1010, y: 335, w: 500, angle: 0, friction: .02, staticFriction: .02, parentId: frameId },
    { id: skaterId, kind: "block", color: "#639bf2", label: "конькобежец", x: 965, y: 285, w: 150, h: 95, mass, parentId: frameId },
    { id: bagId, kind: "block", color: "#ff401c", label: projectile, x: 1160, y: 285, w: 90, h: 65, mass: 3, parentId: frameId },
    { id: idFactory(), kind: "vector", color: "#639bf2", label: "откат", x1: 925, y1: 235, x2: 790, y2: 235, parentId: skaterId },
    { id: idFactory(), kind: "vector", color: "#ff401c", label: "бросок", x1: 1200, y1: 235, x2: 1250, y2: 235, parentId: bagId },
    { id: idFactory(), kind: "vector", color: "#ffffff", label: "N", forceRole: "external", x1: 965, y1: 285, x2: 965, y2: 190, parentId: skaterId },
    { id: idFactory(), kind: "vector", color: "#ffffff", label: "Fтяж", forceRole: "gravity", x1: 965, y1: 285, x2: 965, y2: 380, parentId: skaterId },
    { id: idFactory(), kind: "vector", color: "#ff401c", label: "Fтр", forceRole: "external", x1: 965, y1: 285, x2: 1080, y2: 285, parentId: skaterId },
  ];
}
