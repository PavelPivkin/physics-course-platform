import { momentumSkaterRecoilTask } from "../../data/boardTasks.ts";
import type { BoardObject } from "./model.ts";
import { defaultTaskSolutionLayout, normalizeTaskSolutionData } from "./task-solution-model.ts";

const DEMO_LABEL = "Импульс · бросок и откат";

export function createGuidedMomentumSkaterTask(idFactory: () => string): BoardObject[] {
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
      "Для короткого времени броска выберите систему «конькобежец + рюкзак». Начальный импульс этой системы равен нулю.",
      "Направьте ось в сторону полёта рюкзака. Проекция скорости конькобежца после броска будет отрицательной.",
    ],
    blocks: [
      { id: "friction", kind: "formula", content: "F_{\\text{тр}}=\\mu Mg" },
      { id: "acceleration", kind: "formula", content: "a=\\frac{F_{\\text{тр}}}{M}=\\mu g" },
      { id: "kinematics", kind: "formula", content: "0=u^2-2as" },
      { id: "recoil-speed", kind: "formula", content: "u=\\sqrt{2\\mu gs}=1\\,\\text{м/с}" },
      { id: "momentum-vector", kind: "formula", content: "\\vec p_{\\text{до}}=\\vec p_{\\text{после}}" },
      { id: "momentum-projection", kind: "formula", content: "0=mv-Mu" },
      { id: "solve", kind: "formula", content: "v=\\frac{Mu}{m}" },
      { id: "substitution", kind: "formula", content: "v=\\frac{48\\,\\text{кг}\\cdot1\\,\\text{м/с}}{3\\,\\text{кг}}" },
      { id: "energy-decoy", kind: "formula", content: "\\frac{Mv^2}{2}=\\frac{mu^2}{2}" },
      { id: "average-decoy", kind: "formula", content: "v=\\frac{s}{t}" },
    ],
    solutionSteps: [
      { id: "split", prompt: "Разобьём процесс на два этапа: торможение после броска и сам короткий бросок." },
      { id: "friction", prompt: "Во время отката конькобежца тормозит сила трения:", expectedBlockId: "friction" },
      { id: "acceleration", prompt: "Найдём модуль ускорения при торможении:", expectedBlockId: "acceleration" },
      { id: "kinematics", prompt: "Свяжем скорость отката сразу после броска с тормозным путём:", expectedBlockId: "kinematics" },
      { id: "recoil-speed", prompt: "Выразим и вычислим скорость отката:", expectedBlockId: "recoil-speed" },
      { id: "momentum-law", prompt: "Для короткого времени броска внешним действием по горизонтали пренебрегаем:", expectedBlockId: "momentum-vector" },
      { id: "projection", prompt: "Направим ось в сторону полёта рюкзака и запишем проекции:", expectedBlockId: "momentum-projection" },
      { id: "solve", prompt: "Выразим скорость рюкзака:", expectedBlockId: "solve" },
      { id: "values", prompt: "Подставим найденную скорость отката и массы:", expectedBlockId: "substitution" },
    ],
    assembledBlockIds: [],
    answer: { value: "", unit: "" },
    expected: {
      given: [
        { symbol: "M", value: "48", unit: "кг", siValue: 48, siUnit: "кг" },
        { symbol: "m", value: "3", unit: "кг", siValue: 3, siUnit: "кг" },
        { symbol: "s", value: "2,5", unit: "м", siValue: 2.5, siUnit: "м" },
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
      label: momentumSkaterRecoilTask.title,
      text: momentumSkaterRecoilTask.statement,
      x: 760,
      y: 20,
      w: 1080,
      h: 190,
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
    ...createMomentumDiagram(templateId, idFactory),
  ];
}

function createMomentumDiagram(templateId: string, idFactory: () => string): BoardObject[] {
  const frameId = idFactory();
  const skaterId = idFactory();
  const bagId = idFactory();
  return [
    { id: frameId, kind: "frame", color: "#639bf2", label: "Сразу после броска", x: 1010, y: 275, w: 540, h: 280, parentId: templateId, gravityEnabled: false },
    { id: idFactory(), kind: "axes", color: "#ffffff", x: 805, y: 220, w: 130, h: 110, parentId: frameId },
    { id: idFactory(), kind: "surface", color: "#ffffff", label: "лёд", x: 1010, y: 335, w: 500, angle: 0, friction: .02, staticFriction: .02, parentId: frameId },
    { id: skaterId, kind: "block", color: "#639bf2", label: "конькобежец", x: 965, y: 285, w: 150, h: 95, mass: 48, parentId: frameId },
    { id: bagId, kind: "block", color: "#ff401c", label: "рюкзак", x: 1160, y: 285, w: 90, h: 65, mass: 3, parentId: frameId },
    { id: idFactory(), kind: "vector", color: "#639bf2", label: "откат", x1: 925, y1: 235, x2: 790, y2: 235, parentId: skaterId },
    { id: idFactory(), kind: "vector", color: "#ff401c", label: "бросок", x1: 1200, y1: 235, x2: 1370, y2: 235, parentId: bagId },
  ];
}
