import type { BoardObject } from "./model.ts";
import { nearestBlockAnchor } from "./diagram-geometry.ts";
import { defaultTaskSolutionLayout, normalizeTaskSolutionData } from "./task-solution-model.ts";

export const GUIDED_FRICTION_DEMO_KEY = "physics-board-guided-friction-demo-v1";
const DEMO_LABEL = "Демонстрация · трение и пружина";
const DEMO_TASK_TITLE = "Коробка, пружина и трение";
const DEMO_TASK_TEXT = "Коробку массой 10 кг равномерно и прямолинейно тянут по горизонтальной поверхности горизонтальной пружиной жёсткостью 200 Н/м. Удлинение пружины 0,2 м. Чему равен коэффициент трения?";

export function upgradeGuidedFrictionDemo(objects: BoardObject[], idFactory: () => string): BoardObject[] {
  const legacy = objects.find((object) => object.kind === "solution-template"
    && object.label === DEMO_LABEL
    && (() => {
      const data = normalizeTaskSolutionData(object.solution);
      const attachedToTask = objects.find((candidate) => candidate.id === object.parentId)?.kind === "task-card";
      const hasDiagramFrame = objects.some((candidate) => candidate.kind === "frame" && candidate.parentId === object.id);
      const diagramFrameIds = new Set(objects.filter((candidate) => candidate.kind === "frame" && candidate.parentId === object.id).map((candidate) => candidate.id));
      const hasUnanchoredSpring = objects.some((candidate) => candidate.kind === "spring" && diagramFrameIds.has(candidate.parentId || "") && candidate.targetId && !candidate.targetAnchor);
      const hasLegacyTaskText = objects.some((candidate) => candidate.kind === "text" && candidate.parentId === object.id
        && ["Задача.", "по горизонтальной", "Удлинение"].some((prefix) => candidate.text?.startsWith(prefix)));
      return data.expected.solutionBlockIds.includes("calculation") || data.diagramHeight < 250 || data.solutionSteps.some((step) => step.prompt.includes("самостоятельно")) || !attachedToTask || !hasDiagramFrame || hasUnanchoredSpring || hasLegacyTaskText;
    })());
  if (!legacy) return objects;
  const replacement = createGuidedFrictionDemo(idFactory).find((object) => object.kind === "solution-template");
  if (!replacement?.solution) return objects;
  const taskCardId = idFactory();
  const hasTaskCard = objects.find((object) => object.id === legacy.parentId)?.kind === "task-card";
  const hasDiagramFrame = objects.some((object) => object.kind === "frame" && object.parentId === legacy.id);
  const legacyDiagramRoots = new Set(hasDiagramFrame ? [] : objects
    .filter((object) => object.parentId === legacy.id && ["axes", "surface", "block", "path", "spring"].includes(object.kind))
    .map((object) => object.id));
  const upgraded = objects
    .filter((object) => !legacyDiagramRoots.has(object.id) && !(object.parentId && legacyDiagramRoots.has(object.parentId)))
    .filter((object) => !(object.kind === "text" && object.parentId === legacy.id && ["Задача.", "по горизонтальной", "Удлинение"].some((prefix) => object.text?.startsWith(prefix))))
    .map((object) => {
      if (object.id === legacy.id) return { ...object, parentId: hasTaskCard ? object.parentId : taskCardId, solution: replacement.solution };
      if (object.kind !== "spring" || object.targetAnchor) return object;
      const parent = objects.find((candidate) => candidate.id === object.parentId);
      const body = objects.find((candidate) => candidate.id === object.targetId);
      if (parent?.kind !== "frame" || parent.parentId !== legacy.id || body?.kind !== "block") return object;
      return { ...object, targetAnchor: nearestBlockAnchor(body, { x: object.x1 || 0, y: object.y1 || 0 }) };
    });
  if (!hasTaskCard) upgraded.unshift(createDemoTaskCard(taskCardId, legacy.x || 760, legacy.y || 450, legacy.w || 1080, legacy.h || 680));
  if (hasDiagramFrame) return upgraded;
  return [...upgraded, ...createFrictionDiagram(legacy.id, idFactory, legacy.x || 760, legacy.y || 450)];
}

export function createGuidedFrictionDemo(idFactory: () => string): BoardObject[] {
  const taskCardId = idFactory();
  const templateId = idFactory();
  const massId = idFactory();
  const stiffnessId = idFactory();
  const extensionId = idFactory();
  const solution = normalizeTaskSolutionData({
    mode: "guided",
    siMode: "decimal",
    diagramHeight: 250,
    givenRows: [
      { id: massId, symbol: "m", value: "", unit: "" },
      { id: stiffnessId, symbol: "k", value: "", unit: "" },
      { id: extensionId, symbol: "\\Delta\\ell", value: "", unit: "" },
    ],
    findRows: [{ id: idFactory(), symbol: "\\mu" }],
    siRows: [],
    hints: [
      "Свяжите инерциальную систему отсчёта с Землёй, ось Ox направьте по движению, а Oy — вертикально вверх.",
      "Равномерное прямолинейное движение означает, что ускорение коробки равно нулю.",
      "Во второй закон Ньютона входят сила тяжести, реакция опоры, сила упругости и сила трения.",
      "Используйте Fтр = μN и закон Гука Fупр = k·Δl. На горизонтальной поверхности N = mg.",
      "После подстановки величин вычислите безразмерный коэффициент трения. Примите g = 10 Н/кг.",
    ],
    blocks: [
      { id: "projection-y", kind: "formula", content: "N - mg = ma_y = 0" },
      { id: "hooke", kind: "formula", content: "F_{\\text{упр}} = k\\Delta\\ell" },
      { id: "wrong-x-decoy", kind: "formula", content: "F_{\\text{упр}} + \\mu N = ma_x" },
      { id: "derive", kind: "formula", content: "\\mu = \\frac{k\\Delta\\ell}{mg}" },
      { id: "newton-vector", kind: "formula", content: "\\vec N + \\vec F_{\\text{тяж}} + \\vec F_{\\text{упр}} + \\vec F_{\\text{тр}} = m\\vec a" },
      { id: "substitution", kind: "formula", content: "\\mu = \\frac{200\\,\\text{Н/м}\\cdot0{,}2\\,\\text{м}}{10\\,\\text{кг}\\cdot10\\,\\text{Н/кг}}" },
      { id: "projection-x", kind: "formula", content: "F_{\\text{упр}} - \\mu N = ma_x" },
      { id: "system", kind: "formula", content: "\\begin{cases} F_{\\text{упр}}-\\mu N=0 \\\\ N-mg=0 \\\\ F_{\\text{упр}}=k\\Delta\\ell \\end{cases}" },
      { id: "force-decoy", kind: "formula", content: "F = ma" },
    ],
    solutionSteps: [
      {
        id: "reference-frame",
        prompt: "Выберем инерциальную систему отсчёта, связанную с Землёй. Ось Ox направим горизонтально по движению коробки, ось Oy — вертикально вверх. Коробку считаем материальной точкой, так как она движется поступательно.",
      },
      { id: "newton-law", prompt: "Запишем второй закон Ньютона в векторной форме:", expectedBlockId: "newton-vector" },
      { id: "axis-x", prompt: "Спроецируем уравнение на ось Ox, учитывая Fтр = μN:", expectedBlockId: "projection-x" },
      { id: "axis-y", prompt: "Спроецируем уравнение на ось Oy. Вертикального ускорения нет:", expectedBlockId: "projection-y" },
      { id: "hooke-law", prompt: "Запишем закон Гука для растянутой пружины:", expectedBlockId: "hooke" },
      { id: "equations", prompt: "Получили систему трёх уравнений. Коробка движется равномерно, поэтому aₓ = 0:", expectedBlockId: "system" },
      { id: "solve", prompt: "Решим систему относительно коэффициента трения:", expectedBlockId: "derive" },
      { id: "values", prompt: "Подставим значения:", expectedBlockId: "substitution" },
    ],
    assembledBlockIds: [],
    answer: { value: "", unit: "" },
    expected: {
      given: [
        { symbol: "m", value: "10", unit: "кг", siValue: 10, siUnit: "кг" },
        { symbol: "k", value: "200", unit: "Н/м", siValue: 200, siUnit: "Н/м" },
        { symbol: "\\Delta\\ell", value: "0,2", unit: "м", siValue: .2, siUnit: "м" },
      ],
      find: ["\\mu"],
      solutionBlockIds: ["newton-vector", "projection-x", "projection-y", "hooke", "system", "derive", "substitution"],
      answer: { value: "0,4", unit: "" },
    },
  });

  return [
    createDemoTaskCard(taskCardId),
    {
      id: templateId,
      kind: "solution-template",
      color: "#ffffff",
      label: DEMO_LABEL,
      parentId: taskCardId,
      x: 760,
      y: 450,
      w: 1080,
      h: 680,
      solution,
      solutionLayout: defaultTaskSolutionLayout(),
    },
    ...createFrictionDiagram(templateId, idFactory),
  ];
}

function createDemoTaskCard(id: string, solutionX = 760, solutionY = 450, solutionWidth = 1080, solutionHeight = 680): BoardObject {
  const height = 180;
  return {
    id, kind: "task-card", color: "#ffffff", label: DEMO_TASK_TITLE, text: DEMO_TASK_TEXT,
    x: solutionX, y: solutionY - solutionHeight / 2 - height / 2, w: solutionWidth, h: height,
  };
}

function createFrictionDiagram(templateId: string, idFactory: () => string, centerX = 760, centerY = 450): BoardObject[] {
  const dx = centerX - 760, dy = centerY - 450;
  const frameId = idFactory();
  const blockId = idFactory();
  const blockCenter = { x: 1000 + dx, y: 280 + dy };
  const vector = (label: string, x2: number, y2: number, forceRole: "external" | "gravity" = "external"): BoardObject => ({
    id: idFactory(), kind: "vector", color: "#ffffff", label, forceRole,
    x1: blockCenter.x, y1: blockCenter.y, x2: x2 + dx, y2: y2 + dy, parentId: blockId,
  });
  return [
    { id: frameId, kind: "frame", color: "#639bf2", label: "Схема", x: 1010 + dx, y: 255 + dy, w: 540, h: 280, parentId: templateId, gravityEnabled: false },
    { id: idFactory(), kind: "axes", color: "#ffffff", x: 820 + dx, y: 235 + dy, w: 140, h: 130, parentId: frameId },
    { id: idFactory(), kind: "surface", color: "#ffffff", label: "", x: 1010 + dx, y: 330 + dy, w: 500, angle: 0, friction: 0, staticFriction: 0, parentId: frameId },
    { id: blockId, kind: "block", color: "#639bf2", label: "m", x: blockCenter.x, y: blockCenter.y, w: 120, h: 80, mass: 10, parentId: frameId },
    { id: idFactory(), kind: "path", color: "#ffffff", points: [{ x: 1245 + dx, y: 205 + dy }, { x: 1245 + dx, y: 330 + dy }], parentId: frameId },
    { id: idFactory(), kind: "spring", color: "#639bf2", x1: 1245 + dx, y1: blockCenter.y, x2: 1060 + dx, y2: blockCenter.y, stiffness: 200, targetId: blockId, targetAnchor: "right", parentId: frameId },
    vector("N", 1000, 180),
    vector("Fтяж", 1000, 390, "gravity"),
    vector("Fтр", 885, 280),
    vector("Fупр", 1125, 280),
  ];
}
