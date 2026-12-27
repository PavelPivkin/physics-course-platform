import { KonvaBoardRenderer } from "./physics/konva-board-renderer";
import { CollaborationController } from "./physics/collaboration-controller";
import { buildLiveRoomUrl, resolveBoardSignalUrl } from "./physics/board-signal-url";
import { BoardAudio } from "./physics/rtc-audio";
import { BoardFieldPreview } from "./physics/board-preview";
import { previewPoints, readPreviewPoints } from "./physics/preview-points";
import { BoardPresence, participantLabel } from "./physics/board-presence";
import { getStore } from "../lib/gamification/client";
import { contextPanelState } from "./physics/context-panel";
import { BOARD_SETTINGS_KEY, normalizeBoardSettings, physicsEpsilonForLevel, physicsEpsilonLevel, snapVectorEnd } from "./physics/board-settings";
import { FixedStepClock, PHYSICS_STEP_MS } from "./physics/fixed-step-clock";
import { attachmentPoints, bodyAnchorPoint, frameAnchorPoint, nearestAttachmentPoint, nearestBodyAnchor, type AttachmentPoint, type BodyAnchor, type FrameAnchor } from "./physics/diagram-geometry";
import { capabilityForTool, parseBoardEmbedConfig, type BoardEmbedCapability } from "./physics/embed-config";
import { MAX_FORMULA_SOURCE_LENGTH, normalizeFormulaSource } from "./physics/formula-model";
import { applySnippet } from "./physics/formula-snippet";
import { FormulaOverlay, renderFormula } from "./physics/formula-overlay";
import { BoardTextEditor } from "./physics/text-editor";
import { fitBoardText, textCaretIndex } from "./physics/text-layout";
import { nextIndexedForceLabel } from "./physics/force-label.ts";
import type { MatterFrameEngine } from "./physics/matter-frame-engine";
import { annotationHostAt, annotationLimits, annotationShiftInto, ensureTextSize, formulaAnchor, formulaClipboardItems, pastedFormulas, selectedAnnotationHost, templateAt, type FormulaClipboardItem } from "./physics/annotation-placement";
import { BOARD_TEXT_LIMIT, TEXT_PAD_X, TEXT_PAD_Y, forceRoleForLabel, PhysicsScene, textBox, type BoardObject, type Bounds, type ObjectKind, type Point, type ResizeHandle } from "./physics/model";
import { createDefaultFrame, createPlacementObject, isPlacementTool } from "./physics/object-factory";
import { SceneHistory } from "./physics/scene-history";
import { SelectionController } from "./physics/selection-controller";
import { SnapController, type SnapGuide } from "./physics/snap-controller";
import { createBoardDocument, readBoardInk, readBoardPayload, SCENE_SCHEMA_VERSION, selectFrameObjects, serializeBoardDocument, STORAGE_KEY, type BoardDocument } from "./physics/scene-storage";
import { TaskSolutionOverlay } from "./physics/task-solution-overlay";
import { InkCanvasLayer } from "./physics/ink/ink-canvas-layer";
import { InkSelectionPanel } from "./physics/ink/ink-selection-panel";
import { chunkStrokes, INK_STORAGE_KEY, InkHistory, InkStateAssembler, InkStore, normalizeInkOp, parseInk, serializeInk, type InkOp } from "./physics/ink/ink-store";
import { InkTools, type InkToolName } from "./physics/ink/ink-tools";
import { INK_LIMITS, normalizeInkStrokes } from "./physics/ink/ink-model";
import { attachTargetName, createInkGroup, findAttachTarget, INK_GROUP_LIMIT, inkGroupStrokesInWorld } from "./physics/ink/ink-group";
import { UndoLog, type UndoKind } from "./physics/ink/undo-log";
import { coupleEmbeddedFrameResize, coupleSolutionTemplateResize, syncAllSolutionFrameLayouts, syncSolutionFrameLayout } from "./physics/task-solution-frame-layout";
import { normalizeTaskSolutionData, normalizeTaskSolutionLayout, taskSolutionCheckMessage, validateTaskSolution, type SolutionBlock, type TaskSolutionData } from "./physics/task-solution-model";
import { createGuidedFrictionDemo, GUIDED_FRICTION_DEMO_KEY, upgradeGuidedFrictionDemo } from "./physics/task-solution-demo";
import { alignAttachedTaskCard, attachTaskCardNear, detachSolutionFromTask } from "./physics/task-card-layout";
import { openBoardWorkspace } from "../lib/boards/workspace";
import { openBankEdit, saveBankEditDraft, type BankEditSession } from "../lib/boards/bank-edit";
import { getAccount } from "../lib/gamification/account";
import { createBankRepository } from "../lib/bank/repository";
import { SavedBoardLive } from "../lib/boards/live";
import { GroupBoardLive, browserGroupDeps, type GroupRoomState } from "../lib/boards/group-live";
import { INK_DELTA_NUMBERS } from "../lib/boards/group-protocol";
import { RemoteParticipants } from "./physics/remote-participants";
import { VoiceMesh } from "../lib/boards/voice-mesh";
import { fetchIceServers } from "../lib/boards/ice";
import { resolveApiBase } from "../lib/gamification/api";
import { boardTaskById, displayedBoardTaskId } from "../data/boardTasks";
import { formulaPaletteSections, parseFormulaPaletteSection } from "../data/boardFormulas";
import { cloneTaskGroup, createTaskDocument, objectsForCatalogItem, solutionDiagramFrameId, type TaskPlacementMode } from "./physics/task-scenes";
import { pointerDownIntent } from "./physics/pointer-intent";
import { isTouchBoardMode, overlayPassesPointer, startingTool } from "./physics/touch-mode";
import {
  beginOverlayGesture,
  cancelOverlayGesture,
  endOverlayGesture,
  idleOverlayGesture,
  isBoardOverlayTarget,
  isOverlayTextField,
  moveOverlayGesture,
  shouldHandleOverlayPanGesture,
  type OverlayGestureState,
} from "./physics/touch-overlay-gesture";

async function startBoard() {

// Stateful Canvas controllers are re-created together after development updates.
if (import.meta.hot) {
  const reloadStatefulBoard = () => window.location.reload();
  import.meta.hot.on("vite:beforeUpdate", reloadStatefulBoard);
  import.meta.hot.dispose(() => import.meta.hot?.off("vite:beforeUpdate", reloadStatefulBoard));
}

const app = document.querySelector<HTMLElement>("[data-board-app]")!;
const canvas = document.querySelector<HTMLDivElement>("[data-physics-canvas]")!;
const boardWorkspace = document.querySelector<HTMLElement>(".board-workspace")!;
const formulaOverlayRoot = document.querySelector<HTMLElement>("[data-formula-overlay]")!;
const textEditorOverlayRoot = document.querySelector<HTMLElement>("[data-text-editor-overlay]")!;
const taskSolutionOverlayRoot = document.querySelector<HTMLElement>("[data-task-solution-overlay]")!;
const inkOverlayRoot = document.querySelector<HTMLElement>("[data-ink-overlay]")!;
const contextPanel = document.querySelector<HTMLElement>("[data-context-panel]");
const inspectorPanelSection = document.querySelector<HTMLElement>("[data-context-section='inspector']");
const forcePanelSection = document.querySelector<HTMLElement>("[data-context-section='forces']");
const simulationPanelSection = document.querySelector<HTMLElement>("[data-context-section='simulation']");

if (!app || !canvas || !boardWorkspace || !formulaOverlayRoot || !textEditorOverlayRoot || !taskSolutionOverlayRoot || !inkOverlayRoot) {
  throw new Error("Physics board root is missing");
}

const toolButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-tool]")];
const selectionEmpty = document.querySelector<HTMLElement>("[data-selection-empty]");
const selectionFields = document.querySelector<HTMLElement>("[data-selection-fields]");
const selectionSummary = document.querySelector<HTMLElement>("[data-selection-summary]");
const selectionDelete = document.querySelector<HTMLButtonElement>("[data-selection-fields] [data-action='delete']");
const labelInput = document.querySelector<HTMLInputElement>("[data-object-label]");
const labelCaption = document.querySelector<HTMLElement>("[data-object-label-caption]");
const editFormulaButton = document.querySelector<HTMLButtonElement>("[data-edit-formula]");
const editSolutionTemplateButton = document.querySelector<HTMLButtonElement>("[data-edit-solution-template]");
const ungroupInkButton = document.querySelector<HTMLButtonElement>("[data-ungroup-ink]");
const formulaDialog = document.querySelector<HTMLDialogElement>("[data-formula-dialog]");
const formulaSourceInput = document.querySelector<HTMLTextAreaElement>("[data-formula-source]");
const formulaPreview = document.querySelector<HTMLElement>("[data-formula-preview]");
const saveFormulaButton = document.querySelector<HTMLButtonElement>("[data-save-formula]");
const formulaSnippetButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-formula-snippet]")];
const formulaPalette = document.querySelector<HTMLElement>("[data-formula-palette]");
const formulaPaletteToggle = document.querySelector<HTMLButtonElement>("[data-toggle-formula-palette]");
const penColorButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-ink-color]")];
const penPopover = document.querySelector<HTMLElement>("[data-pen-popover]");
const penToggle = document.querySelector<HTMLButtonElement>("[data-pen-toggle]");
const toolRail = document.querySelector<HTMLElement>(".tool-rail");
const toolMoreToggle = document.querySelector<HTMLButtonElement>("[data-tool-more-toggle]");
const toolMoreMenu = document.querySelector<HTMLElement>("[data-tool-more-menu]");
const physicsPalette = document.querySelector<HTMLElement>("[data-physics-palette]");
const physicsPaletteToggle = document.querySelector<HTMLButtonElement>("[data-toggle-physics-palette]");
const toast = document.querySelector<HTMLElement>("[data-board-toast]");
const zoomOutput = document.querySelector<HTMLOutputElement>("[data-zoom-value]");
const statusPill = document.querySelector<HTMLElement>("[data-connection-status]");
const dialog = document.querySelector<HTMLDialogElement>("[data-collaboration-dialog]");
const dialogStatus = document.querySelector<HTMLElement>("[data-dialog-status]");
const shareResult = document.querySelector<HTMLElement>("[data-share-result]");
const shareInput = document.querySelector<HTMLInputElement>("[data-share-link]");
const properties = document.querySelector<HTMLElement>("[data-object-properties]");
const tasksDialog = document.querySelector<HTMLDialogElement>("[data-tasks-dialog]");
const taskHintsDialog = document.querySelector<HTMLDialogElement>("[data-task-hints-dialog]");
const taskHintsTitle = document.querySelector<HTMLElement>("[data-task-hints-title]");
let pendingTaskId = "";
const forceScale = document.querySelector<HTMLSelectElement>("[data-force-scale]");
const simulationState = document.querySelector<HTMLElement>("[data-simulation-state]");
const gravityInput = document.querySelector<HTMLInputElement>("[data-gravity]");
const simulationSpeedInput = document.querySelector<HTMLSelectElement>("[data-simulation-speed]");
const boardSettingsDialog = document.querySelector<HTMLDialogElement>("[data-board-settings-dialog]");
const vectorAngleStepInput = document.querySelector<HTMLInputElement>("[data-vector-angle-step]");
const physicsEpsilonInput = document.querySelector<HTMLInputElement>("[data-physics-epsilon]");
const physicsEpsilonOutput = document.querySelector<HTMLOutputElement>("[data-physics-epsilon-output]");
const inkSmoothingInput = document.querySelector<HTMLInputElement>("[data-ink-smoothing]");
const inkSmoothingOutput = document.querySelector<HTMLOutputElement>("[data-ink-smoothing-output]");
const inkShapeSnapInput = document.querySelector<HTMLInputElement>("[data-ink-shape-snap]");
const jsonImportEnabled = document.querySelector<HTMLInputElement>("[data-json-import-enabled]");
const jsonExportEnabled = document.querySelector<HTMLInputElement>("[data-json-export-enabled]");
const importBoardButton = document.querySelector<HTMLButtonElement>("[data-import-board]");
const exportBoardButton = document.querySelector<HTMLButtonElement>("[data-export-board]");
const importBoardFile = document.querySelector<HTMLInputElement>("[data-import-board-file]");
const solutionConfigDialog = document.querySelector<HTMLDialogElement>("[data-solution-config-dialog]");
const solutionModeInput = document.querySelector<HTMLSelectElement>("[data-solution-mode]");
const solutionExpectedGivenInput = document.querySelector<HTMLTextAreaElement>("[data-solution-expected-given]");
const solutionExpectedFindInput = document.querySelector<HTMLInputElement>("[data-solution-expected-find]");
const solutionHintsSourceInput = document.querySelector<HTMLTextAreaElement>("[data-solution-hints-source]");
const solutionBlocksSourceInput = document.querySelector<HTMLTextAreaElement>("[data-solution-blocks-source]");
const solutionBlockOrderInput = document.querySelector<HTMLInputElement>("[data-solution-block-order]");
const solutionExpectedAnswerInput = document.querySelector<HTMLInputElement>("[data-solution-expected-answer]");
const solutionExpectedAnswerUnitInput = document.querySelector<HTMLInputElement>("[data-solution-expected-answer-unit]");
const solutionHintsDialog = document.querySelector<HTMLDialogElement>("[data-solution-hints-dialog]");
const solutionHintsList = document.querySelector<HTMLOListElement>("[data-solution-hints-list]");

const COLORS = new Set(["#ff401c", "#639bf2", "#0b1e33", "#ffffff"]);
const params = new URLSearchParams(window.location.search);
const embedConfig = parseBoardEmbedConfig(params, window.self !== window.top);
const liveMode = !embedConfig.embedded && (params.has("room") || params.get("live") === "1");
const editId = params.get("edit")?.trim() || "";
if (liveMode && (params.has("board") || params.has("task") || editId)) throw new Error("Общая доска и временная комната открываются по отдельным ссылкам");
if (editId && (params.has("board") || params.has("task"))) throw new Error("Правка банка открывается отдельно от доски ученика");
const sceneStorageKey = liveMode ? `physics-live-scene:${params.get("room") || "host"}` : STORAGE_KEY;
const inkStorageKey = liveMode ? `physics-live-ink:${params.get("room") || "host"}` : INK_STORAGE_KEY;
const savedStatus = document.querySelector<HTMLElement>("[data-saved-board-status]");
let bankEdit: BankEditSession | null = null;
if (editId && !embedConfig.embedded && !liveMode) {
  try {
    bankEdit = await openBankEdit(editId, (text) => {
      window.dispatchEvent(new CustomEvent("physics:bank-edit-status", { detail: text }));
    });
  } catch (error) {
    const message = document.querySelector<HTMLElement>("[data-board-loading-message]");
    if (message) message.textContent = error instanceof Error ? error.message : "Не удалось открыть правку банка";
    return;
  }
}
const workspace = !bankEdit && !embedConfig.embedded && !liveMode ? await openBoardWorkspace(params, (text) => {
  if (savedStatus) savedStatus.textContent = text;
}) : null;
const homeworkPause = (() => {
  try { return Boolean(sessionStorage.getItem("physics-homework-board-pause")); } catch { return false; }
})();
if (!homeworkPause) document.querySelector<HTMLElement>("[data-board-loading]")!.hidden = true;
const savedBar = document.querySelector<HTMLElement>("[data-saved-board-bar]");
if (savedBar) savedBar.hidden = !workspace;
if (workspace) {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  document.querySelector<HTMLElement>("[data-saved-board-title]")!.textContent = workspace.board.title;
  const access = document.querySelector<HTMLAnchorElement>("[data-board-access]")!;
  access.hidden = !workspace.cloud || workspace.board.role !== "owner";
  access.href = `${base}board/?manage=${encodeURIComponent(workspace.board.id)}`;
  document.querySelector<HTMLElement>("[data-open-collaboration]")!.hidden = true;
  if (workspace.homework) {
    access.hidden = true;
    document.querySelector<HTMLElement>("[data-open-collaboration]")!.hidden = true;
  }
}
if (bankEdit) document.querySelector<HTMLElement>("[data-open-collaboration]")!.hidden = true;
let bankPreviewing = false;
let bankSolutionHistoryAt = 0;
/** Панель сама прислала шаблон: назад ей его слать не нужно, иначе сбивается набор текста. */
let bankSolutionEcho = false;
let bankWorkingDoc: BoardDocument | null = bankEdit?.scene ?? null;
type TimedPointerPoint = Point & { createdAt: number; strokeId: number };

let objects: BoardObject[] = bankEdit
  ? normalizeObjects(readBoardPayload(bankEdit.scene))
  : workspace ? normalizeObjects(readBoardPayload(workspace.board.document)) : embedConfig.embedded ? [] : loadBoard();
syncAllSolutionFrameLayouts(objects);
let scene = new PhysicsScene(objects);
const selection = new SelectionController();
let activeTool = embedConfig.embedded ? "none" : isTouchBoardMode() ? "pan" : "select";
boardWorkspace.toggleAttribute("data-overlay-pass", overlayPassesPointer(activeTool, isTouchBoardMode()));
boardWorkspace.dataset.boardTool = activeTool;
let activeForce: string | null = null;
let pointerStart: Point | null = null;
let draftObject: BoardObject | null = null;
let placementPreview: BoardObject | null = null;
let hoveredObjectId: string | null = null;
let activeAttachmentId: string | null = null;
let attachmentFeedbackTimer: number | undefined;
let selectionBox: { start: Point; end: Point } | null = null;
const history = new SceneHistory();
const snapController = new SnapController();
let snapGuides: SnapGuide[] = [];
let toastTimer = 0;
let lastLocalCursor: Point | null = null;
let sharedPointer: Point | null = null;
let localPointerTrail: TimedPointerPoint[] = [];
let localPointerStroke = 0;
let pointerTrailFrame = 0;
let pendingAutoFrame: BoardObject | null = null;
let simulating = false;
let simulationPaused = false;
let simulationFrame = 0;
let simulationSnapshot = "";
let simulatingFrameId: string | null = null;
let matterEngine: MatterFrameEngine | null = null;
const simulationClock = new FixedStepClock();
let forceUnit = 1;
let boardSettings = loadBoardSettings();
let spacePressed = false;
let cameraDrag: { pointerId: number; x: number; y: number } | null = null;
const touchPoints = new Map<number, { x: number; y: number }>();
let pinchDistance = 0;
let pinchCenter: Point | null = null;
let overlayGesture: OverlayGestureState = idleOverlayGesture();
let overlayGestureTarget: Element | null = null;
let suppressOverlayClick = false;
const overlayTouchIds = new Set<number>();
const renderer = new KonvaBoardRenderer(canvas);
const formulaOverlay = new FormulaOverlay(formulaOverlayRoot);
let textEditChanged = false;
let pendingTextEditId: string | null = null;
const textEditor = new BoardTextEditor(textEditorOverlayRoot, (value) => applyTextTyping(value), () => finishTextEdit(), (handle, event) => startTextHandleDrag(handle, event));
let formulaEditingId: string | null = null;
let pendingFormula: { text: string; custom: boolean } | null = null;
let formulaClipboard: FormulaClipboardItem[] = [];
let formulaPasteGeneration = 0;
let solutionEditingId: string | null = null;
const taskSolutionOverlay = new TaskSolutionOverlay(taskSolutionOverlayRoot, {
  editable: () => hasCapability("edit") && !simulationSceneLocked(),
  onCommit: (objectId, data) => {
    commit(() => {
      const object = scene.get(objectId);
      if (object?.kind === "solution-template") object.solution = data;
    });
  },
  onLayoutCommit: (objectId, layout) => {
    commit(() => {
      const object = scene.get(objectId);
      if (object?.kind === "solution-template") {
        object.solutionLayout = normalizeTaskSolutionLayout(layout, finite(object.w, 1080), finite(object.h, 680));
        syncSolutionFrameLayout(objects, object.id);
        alignAttachedTaskCard(objects, object.id);
      }
    });
  },
  onContentHeight: (objectId, requiredHeight) => {
    const object = scene.get(objectId);
    if (object?.kind !== "solution-template") return;
    const currentHeight = finite(object.h, 680);
    const nextHeight = clamp(Math.ceil(requiredHeight), 480, 4800);
    if (nextHeight <= currentHeight + 1) return;
    const top = finite(object.y) - currentHeight / 2;
    object.h = nextHeight;
    object.y = top + nextHeight / 2;
    object.solutionLayout = normalizeTaskSolutionLayout(object.solutionLayout, finite(object.w, 1080), nextHeight);
    syncSolutionFrameLayout(objects, object.id);
    alignAttachedTaskCard(objects, object.id);
    scene = new PhysicsScene(objects);
    saveAndSync();
    render();
  },
  onHints: openSolutionHints,
  onCheck: checkTaskSolution,
});

// Слой чернил: один холст на всю доску. Штрихи живут не в массиве объектов сцены, а в отдельном хранилище.
const inkStore = new InkStore();
const inkHistory = new InkHistory();
const undoLog = new UndoLog();
const inkAssembler = new InkStateAssembler();
const inkLayer = new InkCanvasLayer(inkOverlayRoot);
let inkSaveTimer = 0;
let inkDirty = false;
if (!embedConfig.embedded) {
  try { inkStore.replaceAll(workspace ? readBoardInk(workspace.board.document) || [] : parseInk(localStorage.getItem(inkStorageKey))); } catch {}
}
inkLayer.setStore(inkStore);

const inkTools = new InkTools({
  store: inkStore,
  layer: inkLayer,
  getSmoothing: () => boardSettings.inkSmoothing,
  getShapeSnap: () => boardSettings.inkShapeSnap,
  getColor: () => boardSettings.inkColor || undefined,
  getCamera: () => renderer.cameraTransform,
  toWorld: (event) => toBoardPoint(event),
  commit: (op) => { commitInk(op); },
  onSelectionChange: () => syncInkPanel(),
});

const inkPanel = new InkSelectionPanel(inkOverlayRoot, {
  editable: () => hasCapability("edit") && !simulationSceneLocked(),
  onDelete: (ids) => { commitInk({ type: "remove", ids }); },
  onGroup: groupInk,
});
inkLayer.setFrameCallback(syncInkPanel);

let roomId = params.get("room") || "";
const signalUrl = resolveBoardSignalUrl({
  configured: import.meta.env.PUBLIC_SIGNAL_URL as string | undefined,
  pageSignal: params.get("signal"),
  hostname: window.location.hostname,
});
if (vectorAngleStepInput) vectorAngleStepInput.value = String(boardSettings.vectorAngleStep);
if (physicsEpsilonInput) physicsEpsilonInput.value = String(physicsEpsilonLevel(boardSettings.physicsEpsilon));
if (simulationSpeedInput) simulationSpeedInput.value = String(boardSettings.simulationSpeed);
if (jsonImportEnabled) jsonImportEnabled.checked = boardSettings.allowJsonImport;
if (jsonExportEnabled) jsonExportEnabled.checked = boardSettings.allowJsonExport;
if (inkSmoothingInput) inkSmoothingInput.value = String(boardSettings.inkSmoothing);
if (inkShapeSnapInput) inkShapeSnapInput.checked = boardSettings.inkShapeSnap;
renderInkSmoothingSetting();
renderInkColorSetting();
renderPhysicsEpsilonSetting();
updateJsonActions();
applyEmbedConfiguration();

// Аватары участников и подсветка говорящего: данные идут по P2P-каналу, рисует их React-оверлей.
let savedLive: SavedBoardLive | null = null;
let groupLive: GroupBoardLive | null = null;
/** Чужие курсоры, следы, штрихи и поля ввода: один собеседник в паре, до семи в группе. */
const remotes = new RemoteParticipants();
const audio = new BoardAudio(
  (stream) => window.dispatchEvent(new CustomEvent("physics:remote-audio", { detail: { stream } })),
  () => window.dispatchEvent(new CustomEvent("physics:audio-error")),
);
/** Голос группы: сетка WebRTC между участниками, сервер доски передаёт только сигналы. Создаётся при входе в группу. */
let voice: VoiceMesh | null = null;
let voiceListen = false;
let micStream: MediaStream | null = null;
function applyVoice() {
  if (!groupLive || !voice) return;
  const mode = micStream ? "talk" : voiceListen ? "listen" : "off";
  groupLive.sendVoice(mode); // сначала сервер узнаёт о нашем состоянии, затем уходят сигналы
  voice.setLocalTrack(micStream?.getAudioTracks()[0] ?? null);
  voice.setMode(mode);
}
window.addEventListener("physics:local-audio", (event) => {
  const stream = (event as CustomEvent<{ stream: MediaStream | null }>).detail.stream;
  if (groupLive) { micStream = stream; if (stream) voiceListen = true; applyVoice(); return; }
  void audio.setStream(stream);
});
window.addEventListener("physics:voice-join", () => { voiceListen = true; applyVoice(); });
window.addEventListener("physics:voice-leave", () => { voiceListen = false; micStream = null; applyVoice(); });
window.addEventListener("physics:mute-all", () => groupLive?.requestMute(null));
const fieldPreview = new BoardFieldPreview(boardWorkspace, (message) => sendRealtime(message), (input) => {
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return null;
  if (!input.matches("[data-property], [data-object-label], [data-formula-source]")) return null;
  const object = scene.get(input === formulaSourceInput ? formulaEditingId : selection.primaryId);
  if (!object) return null;
  const bounds = scene.entity(object).bounds();
  const point = { x: (bounds.left + bounds.right) / 2, y: bounds.top };
  sendCursor(point, false, true);
  return { objectId: object.id, field: input.dataset.property || "object-edit", row: "", value: input.value.slice(0, 400), point, latex: input === formulaSourceInput,
    title: input === formulaSourceInput ? "Формула" : input.closest("label")?.querySelector("span")?.textContent?.trim().slice(0, 80) || "Подпись" };
}, (point) => {
  const camera = renderer.cameraTransform;
  return { x: point.x * camera.scale + camera.x, y: point.y * camera.scale + camera.y };
});
let localInk: { points: number[]; color?: string } | null = null;
let inkPreviewAt = 0;
inkLayer.setLiveCallback((points, color) => {
  localInk = points ? { points, color } : null;
  if (points && performance.now() - inkPreviewAt < 40) {
    // В группе дельты уходят чаще раз в секунду: последние точки штриха догоняет короткий хвост.
    if (groupLive && !groupInkTail) groupInkTail = window.setTimeout(() => { groupInkTail = 0; sendInkPreview(); }, 80);
    return;
  }
  inkPreviewAt = performance.now();
  sendInkPreview();
});
let groupInkTail = 0;
let groupInkSent = 0;
/** Группа: штрих уходит дельтами (`from` — смещение в полном списке), остальные дорисовывают его по мере прихода. */
function sendGroupInk() {
  if (!groupLive) return;
  if (!localInk) { if (groupInkSent && groupLive.sendEphemeral({ k: "ink", pts: null, from: 0 }, true)) groupInkSent = 0; return; }
  const all = localInk.points;
  if (all.length < groupInkSent) groupInkSent = 0;
  const chunk = all.slice(groupInkSent, groupInkSent + INK_DELTA_NUMBERS);
  if (!chunk.length) return;
  if (groupLive.sendEphemeral({ k: "ink", pts: chunk, from: groupInkSent, color: localInk.color })) groupInkSent += chunk.length;
}
function sendInkPreview() {
  if (groupLive) { sendGroupInk(); return; }
  sendRealtime({ type: "ink-preview", points: localInk ? previewPoints(localInk.points) : null, color: localInk?.color });
}
const previewTimer = window.setInterval(() => {
  if (localInk) sendInkPreview();
  if (lastLocalCursor) sendCursor(lastLocalCursor, activeTool === "pointer" && Boolean(pointerStart));
  // Предпросмотры чужих штрихов и полей сами гаснут по таймеру реестра; кадр нужен, чтобы это увидеть.
  if (remotes.size) renderPointer();
}, 1000);
function sendRealtime(message: Record<string, unknown>) {
  if (groupLive) {
    if (message.type !== "field-preview") return false;
    const field = (message.field as Record<string, unknown> | null) ?? null;
    return groupLive.sendEphemeral({ k: "field", field }, field === null);
  }
  return savedLive ? savedLive.sendMessage(message) : collaboration.sendRealtime(message);
}
function clearRemotePresence() {
  presence.peerLeft(); remotes.clear(); renderPointer();
}
/** Курсор собеседника (парный режим): точка или `null`, если указатель ушёл. */
function receiveCursor(point: Point | null, drawing: boolean, strokeStart: boolean) {
  if (point) remotes.moveCursor(0, point, drawing, strokeStart); else remotes.hideCursor(0);
  renderPointer();
}
function handleRealtime(message: Record<string, unknown>) {
  if (presence.handleMessage(message)) { renderPointer(); return; }
  if (message.type === "field-preview") {
    const field = message.field === null ? null : BoardFieldPreview.read(message);
    if (message.field === null || field) { remotes.setField(0, field); renderPointer(); }
  }
  if (message.type === "ink-preview") {
    if (message.points === null) { remotes.setInkFull(0, null); renderPointer(); return; }
    const points = readPreviewPoints(message.points);
    if (!points) return;
    remotes.setInkFull(0, points, typeof message.color === "string" && /^#[0-9a-f]{6}$/i.test(message.color) ? message.color : undefined);
    renderPointer();
  }
}
window.addEventListener("pagehide", () => { clearInterval(previewTimer); fieldPreview.dispose(); collaboration.disconnect(); });
const presence = new BoardPresence({
  send: (message) => groupLive ? false : savedLive ? savedLive.sendMessage(message) : collaboration.sendMessage(message),
  emit: (participants) => window.dispatchEvent(new CustomEvent("physics:board-participants", { detail: groupLive ? groupDetail() : { participants } })),
  profile: () => {
    const state = getStore().getState();
    return { role: state.profile.role === "student" ? "student" : "teacher", name: state.profile.displayName, avatar: state.avatar as unknown as Record<string, string> };
  },
});
window.addEventListener("physics:participants-request", () => window.dispatchEvent(new CustomEvent("physics:board-participants", { detail: groupLive ? groupDetail() : { participants: presence.participants() } })));
window.addEventListener("physics:local-speaking", (event) => {
  const speaking = (event as CustomEvent<{ speaking?: boolean }>).detail?.speaking === true;
  if (groupLive) { localSpeaking = speaking; groupLive.sendEphemeral({ k: "pres", speaking }, true); emitGroupParticipants(); return; }
  presence.setLocalSpeaking(speaking);
});
let localSpeaking = false;
const speakingSlots = new Set<number>();
/** Состав группы для панели участников: имя, роль и аватар выдаёт сервер, «говорит» приходит эфемерным сообщением. */
function groupParticipants() {
  if (!groupLive?.active) return [];
  const mine = groupLive.slot;
  return groupLive.roster.filter((member) => member.online || member.slot === mine).map((member) => ({
    id: member.slot === mine ? "local" : `slot-${member.slot}`,
    role: member.role, name: member.name, avatar: member.avatar,
    speaking: member.slot === mine ? localSpeaking : speakingSlots.has(member.slot),
  }));
}
function groupDetail() { return { participants: groupParticipants(), group: true, moderator: Boolean(groupLive?.moderator) }; }
function emitGroupParticipants() { window.dispatchEvent(new CustomEvent("physics:board-participants", { detail: groupDetail() })); }

const collaboration = new CollaborationController({
  audio,
  getIceServers: () => fetchIceServers(resolveApiBase()),
  onRealtime: handleRealtime,
  schemaVersion: SCENE_SCHEMA_VERSION,
  getState: () => objects,
  onState: (incoming) => {
    objects = new PhysicsScene(normalizeObjects(incoming)).validateForces();
    scene = new PhysicsScene(objects);
    selection.clear();
    snapGuides = [];
    if (!embedConfig.embedded && !workspace) try { localStorage.setItem(sceneStorageKey, JSON.stringify(createBoardDocument(objects))); } catch {}
    render();
  },
  onCursor: receiveCursor,
  onConnectionStatus: setConnectionStatus,
  onDialogStatus: setDialogStatus,
  onConnected: () => window.setTimeout(() => dialog?.close(), 650),
  onShareLink: exposeShareLink,
  onInk: handleInkMessage,
  onHostChannelOpen: sendInkState,
  onChannelOpen: () => presence.channelOpened(),
  onPresence: handleRealtime,
  onPeerLeft: clearRemotePresence,
});

render();
window.dispatchEvent(new Event("physics:board-ready"));
setTool(startingTool({ touch: isTouchBoardMode() && !embedConfig.embedded, select: hasCapability("select"), panZoom: hasCapability("panZoom") }));
updateZoom();
if (embedConfig.embedded) void loadEmbeddedScene();
if ((workspace || bankEdit) && objects.length) requestAnimationFrame(() => {
  const bounds = objects.map((object) => scene.entity(object).bounds());
  renderer.fitBounds({ left: Math.min(...bounds.map((b) => b.left)), top: Math.min(...bounds.map((b) => b.top)), right: Math.max(...bounds.map((b) => b.right)), bottom: Math.max(...bounds.map((b) => b.bottom)) }, 48);
  updateZoom(); render();
});
document.querySelector("[data-retry-board-save]")?.addEventListener("click", () => void workspace?.flush());

function lockBankTaskCard(list: BoardObject[]) {
  if (!bankEdit) return list;
  return list.map((object) => object.kind === "task-card"
    ? { ...object, label: bankEdit!.item.title, text: bankEdit!.item.statement }
    : object);
}

function loadBankDocument(document: BoardDocument) {
  objects = lockBankTaskCard(normalizeObjects(readBoardPayload(document)));
  scene = new PhysicsScene(objects);
  selection.clear();
  const ink = readBoardInk(document);
  if (ink) inkStore.replaceAll(ink);
  render();
  emitBankEditReady();
}

function emitBankEditReady() {
  if (!bankEdit) return;
  const template = objects.find((object) => object.kind === "solution-template");
  window.dispatchEvent(new CustomEvent("physics:bank-edit-ready", {
    detail: { title: bankEdit.item.title, status: "Редактируете эталонную сцену", solution: template?.solution, preview: bankPreviewing },
  }));
}

if (bankEdit) {
  objects = lockBankTaskCard(objects);
  const bankInk = readBoardInk(bankEdit.scene);
  if (bankInk) inkStore.replaceAll(bankInk);
  emitBankEditReady();
  window.addEventListener("physics:bank-edit-hello", emitBankEditReady);
  window.addEventListener("physics:bank-edit-save", () => {
    const document = (!bankPreviewing || !bankWorkingDoc) ? createBoardDocument(objects, inkStore.all()) : bankWorkingDoc;
    void bankEdit?.save(document).then(() => {
      window.dispatchEvent(new CustomEvent("physics:bank-edit-saved"));
    }).catch((error) => {
      window.dispatchEvent(new CustomEvent("physics:bank-edit-save-failed"));
      showToast(error instanceof Error ? error.message : "Не удалось сохранить сцену");
    });
  });
  window.addEventListener("physics:bank-edit-reset", () => {
    bankPreviewing = false;
    void bankEdit?.reset().then((document) => {
      bankWorkingDoc = document;
      loadBankDocument(document);
    }).catch((error) => {
      showToast(error instanceof Error ? error.message : "Не удалось вернуть автогенерацию");
    });
  });
  window.addEventListener("physics:bank-edit-preview", (event) => {
    const mode = (event as CustomEvent<"guided" | "template" | "seminar">).detail;
    if (!bankEdit) return;
    if (!bankPreviewing) bankWorkingDoc = createBoardDocument(objects, inkStore.all());
    bankPreviewing = mode !== "guided";
    const source = bankWorkingDoc ?? createBoardDocument(objects, inkStore.all());
    loadBankDocument(createTaskDocument(bankEdit.item.id, {
      mode, scene: source, preserveIds: mode === "guided", statement: bankEdit.item.statement, title: bankEdit.item.title, sceneKind: bankEdit.item.sceneKind,
    }));
  });
  window.addEventListener("physics:bank-edit-history", () => {
    void bankEdit?.api.bankRevisions(bankEdit.item.id).then((result) => {
      window.dispatchEvent(new CustomEvent("physics:bank-edit-revisions", { detail: result.revisions }));
    }).catch((error) => showToast(error instanceof Error ? error.message : "Не удалось загрузить историю"));
  });
  window.addEventListener("physics:bank-edit-restore", (event) => {
    const revision = (event as CustomEvent<number>).detail;
    if (!bankEdit || !revision) return;
    void bankEdit.api.restoreBankRevision(bankEdit.item.id, revision).then(async (restored) => {
      bankEdit!.item.revision = restored.item.revision;
      const next = await bankEdit!.api.bankScene(bankEdit!.item.id);
      bankPreviewing = false;
      if (next.scene) { const prepared = bankEdit!.prepare(next.scene); bankWorkingDoc = prepared; loadBankDocument(prepared); saveBankEditDraft(bankEdit!.item.id, prepared, bankEdit!.item.revision); }
      showToast(`Восстановлена ревизия ${revision}`);
    }).catch((error) => showToast(error instanceof Error ? error.message : "Не удалось восстановить ревизию"));
  });
  window.addEventListener("physics:bank-edit-solution-update", (event) => {
    const data = normalizeTaskSolutionData((event as CustomEvent<TaskSolutionData>).detail);
    const template = objects.find((object) => object.kind === "solution-template");
    if (!template) return;
    if (!requireEditable()) return;
    if (bankPreviewing) { showToast("Это предпросмотр. Вернитесь к режиму «С подсказками», чтобы править шаблон."); return; }
    // Правки панели идут на доску сразу, а в историю попадают пачкой: иначе каждая буква — отдельный шаг «отмены».
    const now = Date.now();
    if (now - bankSolutionHistoryAt > 2000) pushHistory();
    bankSolutionHistoryAt = now;
    template.solution = data;
    bankSolutionEcho = true;
    scene = new PhysicsScene(objects);
    saveAndSync();
    bankSolutionEcho = false;
    render();
  });
}
document.querySelector("[data-latest-board]")?.addEventListener("click", () => {
  if (workspace) {
    // Прежняя копия остаётся в браузере (последние три), файл скачивают отдельной кнопкой.
    try { workspace.useLatest(); }
    catch (error) { showToast(error instanceof Error ? error.message : "Не удалось открыть актуальную версию"); }
  }
});
document.querySelector("[data-download-board-copy]")?.addEventListener("click", downloadWorkingCopy);
const togetherButton = document.querySelector<HTMLButtonElement>("[data-board-together]")!;
const copyLiveButton = document.querySelector<HTMLButtonElement>("[data-board-live-link]")!;
const leaveLiveButton = document.querySelector<HTMLButtonElement>("[data-board-leave-live]")!;
togetherButton.hidden = !workspace?.cloud || Boolean(workspace.homework);
if (workspace?.liveRequested && workspace.liveKind !== "group" && workspace.api && workspace.userId && !workspace.recovery) {
  savedLive = new SavedBoardLive(workspace.api, workspace.board, workspace.userId, {
    audio,
    realtime: handleRealtime,
    channelOpen: () => { setConnectionStatus("online", "Участник на доске"); presence.channelOpened(); },
    peerLeft: () => { clearRemotePresence(); if (savedLive?.active) setConnectionStatus("waiting", "Ждём участника"); },
    session: (active) => setConnectionStatus(active ? "waiting" : "offline", active ? "Ждём участника" : "Совместная сессия отключена"),
    connecting: (active) => {
      if (active && statusPill) { statusPill.dataset.state = "waiting"; statusPill.innerHTML = `<span class="loading loading-dots loading-xs" aria-hidden="true"></span>Подключение`; }
      savedStatus?.setAttribute("aria-busy", String(active));
      const spinner = document.querySelector<HTMLElement>("[data-live-connecting]");
      if (spinner) spinner.hidden = !active;
    },
    capture: () => createBoardDocument(objects, inkStore.all()),
    cursor: receiveCursor,
    busy: () => Boolean(pointerStart || inkTools.active || document.activeElement?.matches("input, textarea, [contenteditable='true']")),
    status: (text) => {
      if (savedStatus) savedStatus.textContent = text;
      updateEditingAvailability(); syncTaskSolutionOverlay();
    },
    render: (doc) => {
      objects = normalizeObjects(readBoardPayload(doc));
      scene = new PhysicsScene(objects); selection.clear(); snapGuides = [];
      inkStore.replaceAll(readBoardInk(doc) || []); inkTools.clearSelection(); inkDirty = false;
      render();
    },
  });
  workspace.attachLive(savedLive);
  togetherButton.textContent = "Переподключиться";
  copyLiveButton.hidden = false; leaveLiveButton.hidden = false;
  void savedLive.connect();
}
const groupButton = document.querySelector<HTMLButtonElement>("[data-board-group]")!;
const lockButton = document.querySelector<HTMLButtonElement>("[data-board-group-lock]")!;
const groupBanner = document.querySelector<HTMLElement>("[data-group-banner]")!;
const groupBannerText = groupBanner.querySelector<HTMLElement>("[data-group-banner-text]")!;
const groupBannerAction = groupBanner.querySelector<HTMLButtonElement>("[data-group-banner-action]")!;
groupButton.hidden = !workspace?.cloud || Boolean(workspace.homework);
let groupRoomState: GroupRoomState | null = null;
let groupIdleAt: number | null = null;
let groupEnd: { message: string; retry: boolean } | null = null;
let groupBannerTimer = 0;
const clock = (ms: number) => { const total = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };
/** Одна строка о том, что важно сейчас: конец сессии, простой, нет преподавателя, доска закрыта. Обновляется раз в секунду, пока идёт обратный отсчёт. */
function renderGroupBanner() {
  window.clearTimeout(groupBannerTimer);
  let text = "", tone = "info", action = "";
  const live = groupLive;
  const serverNow = Date.now() + (groupRoomState?.clockOffset ?? 0);
  let countdown = false;
  if (!live) { groupBanner.hidden = true; return; }
  if (groupEnd) { text = groupEnd.message; tone = "warning"; action = "Подключиться"; }
  else if (live.active && groupIdleAt) { text = `Нет активности. Сессия закроется через ${clock(groupIdleAt - Date.now())}. Любое действие продлит её.`; tone = "warning"; countdown = true; }
  else if (live.active && groupRoomState?.orphanUntil) {
    const grace = groupRoomState.orphanGraceUntil;
    text = grace && serverNow < grace ? "Преподаватель переподключается…" : `Преподавателя нет. Сессия закроется через ${clock(groupRoomState.orphanUntil - serverNow)}.`;
    tone = "warning"; countdown = true;
  }
  else if (live.active && live.isLocked && !live.moderator) text = "Доска закрыта: сейчас редактирует преподаватель.";
  else if (!live.active && live.needsManualConnect) { text = "Нет соединения с групповой сессией."; tone = "warning"; action = "Подключиться"; }
  groupBanner.hidden = !text; groupBanner.dataset.tone = tone;
  groupBannerText.textContent = text;
  groupBannerAction.hidden = !action; groupBannerAction.textContent = action;
  if (countdown) groupBannerTimer = window.setTimeout(renderGroupBanner, 1000);
}
groupBannerAction.addEventListener("click", () => { groupEnd = null; void groupLive?.connect(); renderGroupBanner(); });
function renderGroupControls() {
  const live = groupLive;
  lockButton.hidden = !live?.active || !live.moderator;
  lockButton.textContent = live?.isLocked ? "Открыть доску для всех" : "Закрыть доску для редактирования";
}
lockButton.addEventListener("click", () => { if (groupLive) groupLive.setLocked(!groupLive.isLocked); });
if (workspace?.liveRequested && workspace.liveKind === "group" && workspace.api && workspace.userId && !workspace.recovery) {
  groupLive = new GroupBoardLive(workspace.api, workspace.board, workspace.userId, {
    capture: () => createBoardDocument(objects, inkStore.all()),
    busy: () => Boolean(pointerStart || inkTools.active || document.activeElement?.matches("input, textarea, [contenteditable='true']")),
    status: (text) => {
      if (savedStatus) savedStatus.textContent = text;
      updateEditingAvailability(); syncTaskSolutionOverlay(); renderGroupBanner(); renderGroupControls();
    },
    connecting: (active) => {
      if (active && statusPill) { statusPill.dataset.state = "waiting"; statusPill.innerHTML = `<span class="loading loading-dots loading-xs" aria-hidden="true"></span>Подключение`; }
      savedStatus?.setAttribute("aria-busy", String(active));
      const spinner = document.querySelector<HTMLElement>("[data-live-connecting]");
      if (spinner) spinner.hidden = !active;
    },
    session: (active) => {
      if (active) { groupEnd = null; applyVoice(); }
      else { remotes.clear(); speakingSlots.clear(); groupIdleAt = null; voiceListen = false; micStream = null; voice?.setMode("off"); }
      setConnectionStatus(active ? "online" : "offline", active ? "Групповая сессия" : "Групповая сессия отключена"); renderGroupBanner(); },
    signal: (from, data) => voice?.signal(from, data),
    muteRequest: () => window.dispatchEvent(new CustomEvent("physics:mute-request")),
    roster: (members, self) => {
      remotes.setRoster(members, self.slot);
      voice?.update(self, members.map((member) => ({ slot: member.slot, userId: member.userId, voice: member.voice, online: member.online })));
      // После переподключения сервер не помнит наше состояние голоса: сообщаем его заново.
      const mine = members.find((member) => member.slot === self.slot);
      const wanted = micStream ? "talk" : voiceListen ? "listen" : "off";
      if (mine && mine.voice !== wanted && groupLive?.active) groupLive.sendVoice(wanted);
      for (const slot of [...speakingSlots]) if (!members.some((member) => member.slot === slot && member.online)) speakingSlots.delete(slot);
      const online = members.filter((member) => member.online).length;
      if (online) setConnectionStatus("online", `В сессии: ${online}`);
      emitGroupParticipants(); renderGroupControls(); schedulePointerFrame();
    },
    ephemeral: (slot, message) => {
      if (message.k === "pres") { if (message.speaking) speakingSlots.add(slot); else speakingSlots.delete(slot); emitGroupParticipants(); return; }
      remotes.apply(slot, message); schedulePointerFrame();
    },
    state: (state) => { groupRoomState = state; renderGroupBanner(); renderGroupControls(); },
    idleWarning: (at) => { groupIdleAt = at; renderGroupBanner(); },
    ended: (end) => { groupEnd = { message: end.message, retry: end.retry }; renderGroupBanner(); },
    notice: (message) => showToast(message, 3500),
    // Правки приходят часто: выделение сохраняем (исчезнувшие объекты убираем), а не сбрасываем, как при полной замене доски.
    render: (doc) => {
      const selected = [...selection.ids], primary = selection.primaryId;
      objects = normalizeObjects(readBoardPayload(doc));
      scene = new PhysicsScene(objects); snapGuides = [];
      const alive = selected.filter((id) => scene.get(id));
      selection.replace(alive, primary && alive.includes(primary) ? primary : undefined);
      inkStore.replaceAll(readBoardInk(doc) || []); inkTools.pruneSelection(); inkDirty = false;
      render();
    },
  }, browserGroupDeps());
  voice = new VoiceMesh({
    send: (to, data) => groupLive?.sendSignal(to, data),
    remote: (slot, stream) => window.dispatchEvent(new CustomEvent("physics:remote-audio", { detail: { slot, stream } })),
    iceServers: () => fetchIceServers(resolveApiBase()),
    problem: () => showToast("Не удалось наладить звук с одним из участников. Проверьте сеть или попросите его переподключиться.", 4000),
  });
  window.addEventListener("pagehide", () => voice?.dispose());
  workspace.attachLive(groupLive);
  groupButton.textContent = "Переподключиться";
  copyLiveButton.hidden = false; leaveLiveButton.hidden = false;
  void groupLive.connect();
}
// Мягкая блокировка: поле, которое сейчас набирает другой, не запрещаем, но предупреждаем, чтобы правки не затёрли друг друга.
document.addEventListener("focusin", (event) => {
  if (!groupLive?.active) return;
  const input = event.target instanceof HTMLElement ? event.target : null;
  const editor = input?.closest<HTMLElement>("[data-object-id]");
  const field = input?.dataset.solutionField;
  if (!editor?.dataset.objectId || !field) return;
  const other = fieldPreview.remoteFocus(editor.dataset.objectId, field, input?.dataset.rowId ?? "");
  if (other) showToast(`Это поле сейчас редактирует ${other.label}. Ваши правки могут заменить его ввод.`, 3500);
});
groupButton.addEventListener("click", async () => {
  try {
    if (!workspace?.canJoinLive()) throw new Error("Проверьте аккаунт и локальную копию перед подключением.");
    if (groupLive) { groupEnd = null; await groupLive.connect(); } else await workspace.startLive("group");
  }
  catch (error) { showToast(error instanceof Error ? error.message : "Не удалось начать групповую сессию"); }
});
togetherButton.addEventListener("click", async () => {
  try {
    if (!workspace?.canJoinLive()) throw new Error("Проверьте аккаунт и локальную копию перед подключением.");
    if (savedLive) await savedLive.connect(); else if (groupLive) await groupLive.connect(); else await workspace.startLive();
  }
  catch (error) { showToast(error instanceof Error ? error.message : "Не удалось начать совместную работу"); }
});
copyLiveButton.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(location.href); showToast("Ссылка скопирована. Владелец должен заранее дать участнику доступ к доске."); }
  catch { showToast("Скопируйте адрес доски из строки браузера"); }
});
leaveLiveButton.addEventListener("click", () => {
  // Выход не выбрасывает правки: неподтверждённое остаётся в браузере и уйдёт при следующем подключении.
  savedLive?.stop(); groupLive?.stop();
  const target = new URL(location.href); target.searchParams.delete("together"); location.assign(target);
});
function downloadWorkingCopy() {
  const doc = workspace?.recovery || createBoardDocument(objects, inkStore.all());
  const url = URL.createObjectURL(new Blob([serializeBoardDocument(doc)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = `board-${workspace?.board.id || "copy"}.json`; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (roomId) {
  window.setTimeout(() => connectToRoom(roomId), 350);
}

toolButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const tool = button.dataset.tool || "select";
    // Повторное нажатие на активный карандаш открывает его настройки.
    const reopenPen = tool === "pen" && activeTool === "pen";
    setTool(tool);
    if (reopenPen) setPenPopoverOpen(Boolean(penPopover?.hidden));
    if (button.closest("[data-physics-palette]")) setPhysicsPaletteOpen(false);
  });
});

function setPenPopoverOpen(open: boolean) {
  if (!penPopover || !penToggle) return;
  if (open) {
    setFormulaPaletteOpen(false);
    setPhysicsPaletteOpen(false);
  }
  penPopover.hidden = !open;
  penToggle.setAttribute("aria-expanded", String(open));
}

function setFormulaPaletteOpen(open: boolean) {
  if (!formulaPalette || !formulaPaletteToggle) return;
  if (open) {
    setPhysicsPaletteOpen(false);
    setPenPopoverOpen(false);
  }
  formulaPalette.hidden = !open;
  formulaPaletteToggle.classList.toggle("is-active", open);
  formulaPaletteToggle.setAttribute("aria-expanded", String(open));
  syncToolMoreToggle();
}

function setPhysicsPaletteOpen(open: boolean) {
  if (!physicsPalette || !physicsPaletteToggle) return;
  if (open) {
    setFormulaPaletteOpen(false);
    setPenPopoverOpen(false);
  }
  physicsPalette.hidden = !open;
  physicsPaletteToggle.classList.toggle("is-active", open);
  physicsPaletteToggle.setAttribute("aria-expanded", String(open));
  syncToolMoreToggle();
}

/** Тач-режим: редкие инструменты лежат в меню «три точки» над нижней плашкой. */
function setToolMoreOpen(open: boolean) {
  if (!toolMoreToggle) return;
  if (open) {
    setPenPopoverOpen(false);
    setFormulaPaletteOpen(false);
    setPhysicsPaletteOpen(false);
  }
  app.toggleAttribute("data-tools-more", open);
  toolMoreToggle.setAttribute("aria-expanded", String(open));
}

/** Кнопка «три точки» подсвечена, пока активен инструмент или палитра из меню. */
function syncToolMoreToggle() {
  if (!toolMoreToggle || !toolMoreMenu) return;
  const active = [...toolMoreMenu.querySelectorAll<HTMLElement>(".tool-button")].some((button) => button.classList.contains("is-active"));
  toolMoreToggle.classList.toggle("is-active", active);
}

toolMoreToggle?.addEventListener("click", () => setToolMoreOpen(!app.hasAttribute("data-tools-more")));
toolRail?.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement | null)?.closest<HTMLElement>(".tool-button");
  if (button && button !== toolMoreToggle) setToolMoreOpen(false);
});
document.addEventListener("pointerdown", (event) => {
  if (app.hasAttribute("data-tools-more") && !(event.target as HTMLElement | null)?.closest(".tool-rail")) setToolMoreOpen(false);
});

formulaPaletteToggle?.addEventListener("click", () => setFormulaPaletteOpen(Boolean(formulaPalette?.hidden)));
document.querySelector("[data-close-formula-palette]")?.addEventListener("click", () => setFormulaPaletteOpen(false));
physicsPaletteToggle?.addEventListener("click", () => setPhysicsPaletteOpen(Boolean(physicsPalette?.hidden)));
document.querySelector("[data-close-physics-palette]")?.addEventListener("click", () => setPhysicsPaletteOpen(false));
document.querySelector("[data-close-pen-popover]")?.addEventListener("click", () => setPenPopoverOpen(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && formulaPalette && !formulaPalette.hidden && !formulaDialog?.open) setFormulaPaletteOpen(false);
  if (event.key === "Escape" && physicsPalette && !physicsPalette.hidden) setPhysicsPaletteOpen(false);
  if (event.key === "Escape" && penPopover && !penPopover.hidden) setPenPopoverOpen(false);
  if (event.key === "Escape" && app.hasAttribute("data-tools-more")) setToolMoreOpen(false);
});

document.querySelectorAll<HTMLButtonElement>("[data-force]").forEach((button) => {
  button.addEventListener("click", () => {
    activeForce = button.dataset.force === "auto" ? null : button.dataset.force || null;
    document.querySelectorAll("[data-force]").forEach((item) => item.classList.remove("is-active"));
    button.classList.add("is-active");
    setTool("vector");
    showToast(activeForce ? `Сила ${activeForce}: протяните стрелку от тела` : "Автонумерация сил: F₁, F₂, F₃…");
  });
});

const formulaSectionFilter = formulaPalette?.querySelector<HTMLFormElement>("[data-formula-section-filter]");
formulaSectionFilter?.addEventListener("submit", (event) => event.preventDefault());
formulaSectionFilter?.addEventListener("change", () => fillFormulaPalette());
formulaSectionFilter?.addEventListener("reset", () => fillFormulaPalette(""));
fillFormulaPalette();
formulaPalette?.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-formula]");
  if (!button || !formulaPalette.contains(button)) return;
  insertPaletteFormula(button);
});

function boardTopicIds(taskId: string | null | undefined): string[] {
  const id = displayedBoardTaskId(taskId ?? null);
  return id ? boardTaskById.get(id)?.topicIds ?? [] : [];
}

function selectedFormulaSection() {
  const checked = formulaSectionFilter?.querySelector<HTMLInputElement>("input[type='radio']:checked");
  return parseFormulaPaletteSection(checked?.value);
}

function fillFormulaPalette(sectionId = selectedFormulaSection()) {
  const list = formulaPalette?.querySelector<HTMLElement>("[data-formula-palette-list]");
  if (!list) return;
  const taskId = displayedBoardTaskId(workspace?.board.taskId);
  list.replaceChildren();
  for (const section of formulaPaletteSections(boardTopicIds(taskId), undefined, sectionId)) {
    const group = document.createElement("div");
    group.className = "formula-palette-group";
    const title = document.createElement("p");
    title.className = "physical-palette-group-title";
    title.textContent = section.title;
    const formulas = document.createElement("div");
    formulas.className = "formula-list";
    for (const formula of section.formulas) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.formula = formula.latex;
      button.title = formula.label;
      const latex = document.createElement("span");
      renderFormula(latex, formula.latex);
      button.append(latex);
      formulas.append(button);
    }
    group.append(title, formulas);
    list.append(group);
  }
}

function insertPaletteFormula(button: HTMLButtonElement) {
  if (!requireEditable()) return;
  const text = normalizeFormulaSource(button.dataset.formula || "F = ma");
  const custom = button.hasAttribute("data-formula-custom");
  const host = selectedAnnotationHost(objects, selection.primaryId);
  if (!host) {
    pendingFormula = { text, custom };
    showToast("Кликните во фрейм или в колонку «Решение»");
    return;
  }
  const anchor = formulaAnchor(objects, host);
  placeFormula(text, anchor, host.id, custom);
}

function placePendingFormula(point: Point) {
  const pending = pendingFormula;
  if (!pending || !requireEditable()) return;
  const host = annotationHostAt(objects, point);
  if (!host) {
    showToast("Кликните во фрейм или в колонку «Решение»");
    return;
  }
  pendingFormula = null;
  placeFormula(pending.text, point, host.id, pending.custom);
}

function placeFormula(text: string, point: Point, parentId: string, custom: boolean) {
  const formulaId = createId();
  if (!commit(() => {
    const formula: BoardObject = { id: formulaId, kind: "formula", x: point.x, y: point.y, color: "#ffffff", text, parentId };
    objects.push(formula);
    settleAnnotation(formula);
  })) return;
  selection.replace([formulaId]);
  setTool("select");
  render();
  if (custom) openFormulaEditor(formulaId);
}

function settleAnnotation(object: BoardObject) {
  const limits = annotationLimits(objects, object);
  if (!limits) return;
  const next = new PhysicsScene(objects);
  const shift = annotationShiftInto(next.entity(object).bounds(), limits);
  if (shift.x || shift.y) next.translate([object.id], shift.x, shift.y);
}

function reparentDraggedAnnotations() {
  for (const id of selection.topLevel(scene)) {
    const object = scene.get(id);
    if (!object || (object.kind !== "formula" && object.kind !== "text")) continue;
    const bounds = scene.entity(object).bounds();
    const host = annotationHostAt(objects, { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 });
    if (!host || host.id === object.id || host.id === object.parentId) continue;
    object.parentId = host.id;
  }
}

function clampSolutionAnnotations() {
  let adjusted = false;
  for (const id of selection.topLevel(scene)) {
    const object = scene.get(id);
    if (!object || (object.kind !== "formula" && object.kind !== "text")) continue;
    const parent = scene.get(object.parentId);
    if (parent?.kind !== "solution-template") continue;
    const limits = annotationLimits(objects, object);
    if (!limits) continue;
    const shift = annotationShiftInto(scene.entity(object).bounds(), limits);
    if (!shift.x && !shift.y) continue;
    scene.translate([object.id], shift.x, shift.y);
    adjusted = true;
  }
  return adjusted;
}

function pasteCopiedFormulas() {
  if (!formulaClipboard.length || !requireEditable()) return;
  formulaPasteGeneration += 1;
  const copies = pastedFormulas(formulaClipboard, createId, 24 * formulaPasteGeneration);
  if (!commit(() => {
    for (const copy of copies) {
      objects.push(copy);
      settleAnnotation(copy);
    }
  })) return;
  selection.replace(copies.map((copy) => copy.id));
  render();
}

document.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const action = button.dataset.action;
    if (action === "undo") undo();
    if (action === "redo") redo();
    if (action === "delete") removeSelected();
    if (action === "clear") clearBoard();
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-object-color]").forEach((button) => {
  button.addEventListener("click", () => {
    if (!selection.ids.size) return;
    const color = button.dataset.objectColor || "#ff401c";
    commit(() => {
      scene.setColor(selection.ids, safeColor(color));
      objects = scene.objects;
    });
  });
});

labelInput?.addEventListener("change", () => {
  if (!selection.primaryId) return;
  commit(() => {
    const object = objects.find((item) => item.id === selection.primaryId);
    if (!object) return;
    if (bankEdit && object.kind === "task-card") {
      object.label = bankEdit.item.title;
      object.text = bankEdit.item.statement;
      showToast("Текст условия правится в карточке задачи, не на доске");
      return;
    }
    if (object.kind === "formula") object.text = normalizeFormulaSource(labelInput.value);
    else if (object.kind === "text") return;
    else {
      object.label = labelInput.value.slice(0, object.kind === "task-card" ? 160 : 24);
      if (object.kind === "vector") object.forceRole = forceRoleForLabel(object.label);
    }
  });
});

editFormulaButton?.addEventListener("click", () => openFormulaEditor(selection.primaryId));
ungroupInkButton?.addEventListener("click", () => ungroupInk(selection.primaryId));
formulaSourceInput?.addEventListener("input", () => {
  if (formulaPreview) renderFormula(formulaPreview, formulaSourceInput.value, true);
});
formulaSnippetButtons.forEach((button) => button.addEventListener("click", () => {
  if (!formulaSourceInput) return;
  insertFormulaSnippet(formulaSourceInput, button.dataset.formulaSnippet || "", button.dataset.formulaPlaceholder || "");
  if (formulaPreview) renderFormula(formulaPreview, formulaSourceInput.value, true);
}));
saveFormulaButton?.addEventListener("click", () => {
  if (!formulaEditingId || !formulaSourceInput) return;
  const id = formulaEditingId;
  if (commit(() => {
    const formula = objects.find((object) => object.id === id && object.kind === "formula");
    if (formula) formula.text = normalizeFormulaSource(formulaSourceInput.value);
  })) formulaDialog?.close();
});
formulaDialog?.addEventListener("close", () => { formulaEditingId = null; });
editSolutionTemplateButton?.addEventListener("click", () => openSolutionConfig(selection.primaryId));
document.querySelector<HTMLButtonElement>("[data-save-solution-config]")?.addEventListener("click", saveSolutionConfig);
solutionConfigDialog?.addEventListener("close", () => { solutionEditingId = null; });

forceScale?.addEventListener("change", () => {
  forceUnit = Number(forceScale.value) || 1;
  render();
});
gravityInput?.addEventListener("change", () => {
  const frame = controlledSimulationFrame();
  if (!frame || !requireEditable()) return;
  commit(() => { frame.gravityEnabled = gravityInput.checked; });
});

document.querySelectorAll<HTMLButtonElement>("[data-template]").forEach((button) => {
  button.addEventListener("click", () => {
    insertTemplate(button.dataset.template || "");
    if (button.closest("[data-physics-palette]")) setPhysicsPaletteOpen(false);
  });
});

document.querySelector("[data-open-tasks]")?.addEventListener("click", () => {
  tasksDialog?.showModal();
});
document.querySelector("[data-open-board-settings]")?.addEventListener("click", () => boardSettingsDialog?.showModal());
vectorAngleStepInput?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, vectorAngleStep: Number(vectorAngleStepInput.value) });
  vectorAngleStepInput.value = String(boardSettings.vectorAngleStep);
  try { localStorage.setItem(BOARD_SETTINGS_KEY, JSON.stringify(boardSettings)); } catch {}
  showToast(`Шаг поворота вектора: ${boardSettings.vectorAngleStep}°`);
});
physicsEpsilonInput?.addEventListener("input", renderPhysicsEpsilonSetting);
physicsEpsilonInput?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, physicsEpsilon: physicsEpsilonForLevel(Number(physicsEpsilonInput.value)) });
  matterEngine?.setEpsilon(boardSettings.physicsEpsilon);
  renderPhysicsEpsilonSetting();
  try { localStorage.setItem(BOARD_SETTINGS_KEY, JSON.stringify(boardSettings)); } catch {}
  showToast(`Физическая погрешность: ${formatPhysicsEpsilon(boardSettings.physicsEpsilon)}`);
});
inkSmoothingInput?.addEventListener("input", renderInkSmoothingSetting);
inkSmoothingInput?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, inkSmoothing: Number(inkSmoothingInput.value) });
  inkSmoothingInput.value = String(boardSettings.inkSmoothing);
  renderInkSmoothingSetting();
  persistBoardSettings();
});
function renderInkColorSetting() {
  for (const button of penColorButtons) button.setAttribute("aria-pressed", String(button.dataset.inkColor === boardSettings.inkColor));
  if (penToggle) penToggle.style.setProperty("--pen-color", boardSettings.inkColor || "currentColor");
}
for (const button of penColorButtons) button.addEventListener("click", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, inkColor: button.dataset.inkColor });
  renderInkColorSetting();
  persistBoardSettings();
});
inkShapeSnapInput?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, inkShapeSnap: inkShapeSnapInput.checked });
  persistBoardSettings();
});
simulationSpeedInput?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, simulationSpeed: Number(simulationSpeedInput.value) });
  simulationSpeedInput.value = String(boardSettings.simulationSpeed);
  try { localStorage.setItem(BOARD_SETTINGS_KEY, JSON.stringify(boardSettings)); } catch {}
  showToast(`Скорость симуляции: ${formatSimulationSpeed(boardSettings.simulationSpeed)}`);
});
jsonImportEnabled?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, allowJsonImport: jsonImportEnabled.checked });
  persistBoardSettings();
  updateJsonActions();
});
jsonExportEnabled?.addEventListener("change", () => {
  boardSettings = normalizeBoardSettings({ ...boardSettings, allowJsonExport: jsonExportEnabled.checked });
  persistBoardSettings();
  updateJsonActions();
});
importBoardButton?.addEventListener("click", () => {
  if (boardSettings.allowJsonImport) importBoardFile?.click();
});
exportBoardButton?.addEventListener("click", exportBoardJson);
importBoardFile?.addEventListener("change", importBoardJson);
tasksDialog?.querySelector("form")?.addEventListener("keydown", (event) => {
  if ((event as KeyboardEvent).key === "Enter") event.preventDefault();
});
tasksDialog?.addEventListener("click", (event) => {
  const task = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-task-id]");
  const taskId = task?.dataset.taskId || "";
  if (!task || !taskId) return;
  pendingTaskId = taskId;
  if (taskHintsTitle) {
    taskHintsTitle.textContent = task.dataset.taskTitle
      || boardTaskById.get(taskId)?.title
      || "Задача на доске";
  }
  taskHintsDialog?.showModal();
});
taskHintsDialog?.querySelectorAll<HTMLButtonElement>("[data-task-hints]").forEach((button) => {
  button.addEventListener("click", () => {
    const taskId = pendingTaskId;
    pendingTaskId = "";
    taskHintsDialog?.close();
    attachTask(taskId, button.dataset.taskHints === "yes" ? "guided" : "template");
  });
});
taskHintsDialog?.addEventListener("close", () => {
  pendingTaskId = "";
});

document.querySelectorAll<HTMLButtonElement>("[data-simulation]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.simulation === "toggle") void toggleSimulation();
    else if (button.dataset.simulation === "step") void advanceSimulationStep();
    else resetSimulation();
  });
});

canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointermove", handlePointerMove);
boardWorkspace.addEventListener("pointerdown", handleOverlayPointerDown, { capture: true });
boardWorkspace.addEventListener("pointermove", handleOverlayPointerMove, { capture: true });
boardWorkspace.addEventListener("pointerup", handleOverlayPointerUp, { capture: true });
boardWorkspace.addEventListener("pointercancel", handleOverlayPointerUp, { capture: true });
boardWorkspace.addEventListener("click", (event) => {
  if (!suppressOverlayClick) return;
  suppressOverlayClick = false;
  event.preventDefault();
  event.stopPropagation();
}, { capture: true });
boardWorkspace.addEventListener("dragstart", (event) => {
  if (!shouldHandleOverlayPanGesture({ tool: activeTool, touchBoard: isTouchBoardMode(), panZoom: hasCapability("panZoom") })) return;
  if (isBoardOverlayTarget(event.target)) event.preventDefault();
}, { capture: true });
boardWorkspace.addEventListener("pointermove", (event) => {
  if (activeTool !== "pointer") sendCursor(toBoardPoint(event));
}, { capture: true });
boardWorkspace.addEventListener("focusin", (event) => {
  const target = event.target as HTMLElement;
  if (!target.matches("input, textarea, select")) return;
  const rect = target.getBoundingClientRect();
  sendCursor(toBoardPoint({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 } as PointerEvent), false, true);
});
canvas.addEventListener("pointerup", handlePointerUp);
canvas.addEventListener("pointercancel", handlePointerUp);
canvas.addEventListener("pointerleave", () => {
  if (!pointerStart) canvas.style.cursor = "";
  if (!pointerStart && hoveredObjectId) {
    hoveredObjectId = null;
    render();
  }
  if (!pointerStart && placementPreview) {
    placementPreview = null;
    render();
  }
});
boardWorkspace.addEventListener("wheel", (event) => {
  if (!hasCapability("panZoom")) return;
  const target = event.target instanceof Element ? event.target : null;
  const zoomGesture = event.ctrlKey || event.altKey;
  if (!zoomGesture && target?.closest("[data-unit-suggestions], [data-bank-edit-bar]")) return;
  event.preventDefault();
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvas.clientHeight : 1;
  if (zoomGesture) renderer.zoomAt(Math.exp(-event.deltaY * unit * .01), event.clientX, event.clientY);
  else renderer.panBy(-event.deltaX * unit, -event.deltaY * unit);
  updateZoom();
}, { passive: false, capture: true });

let nativeGestureScale = 1;
const handleNativeGesture = (event: Event) => {
  if (!hasCapability("panZoom")) return;
  event.preventDefault();
  const gesture = event as Event & { scale?: number; clientX?: number; clientY?: number };
  const scale = finite(gesture.scale, 1);
  if (event.type === "gesturestart") {
    nativeGestureScale = scale;
    return;
  }
  if (event.type === "gesturechange" && nativeGestureScale > 0) {
    const clientX = typeof gesture.clientX === "number" ? gesture.clientX : undefined;
    const clientY = typeof gesture.clientY === "number" ? gesture.clientY : undefined;
    renderer.zoomAt(scale / nativeGestureScale, clientX, clientY);
    nativeGestureScale = scale;
    updateZoom();
    return;
  }
  nativeGestureScale = 1;
};
boardWorkspace.addEventListener("gesturestart", handleNativeGesture, { passive: false, capture: true });
boardWorkspace.addEventListener("gesturechange", handleNativeGesture, { passive: false, capture: true });
boardWorkspace.addEventListener("gestureend", handleNativeGesture, { passive: false, capture: true });
boardWorkspace.addEventListener("touchmove", (event) => {
  // Мультитач и однопальцевое перемещение доски не должны прокручивать страницу.
  if ((event.touches.length > 1 || cameraDrag || overlayGesture.phase !== "idle") && hasCapability("panZoom")) event.preventDefault();
}, { passive: false, capture: true });

document.querySelectorAll<HTMLButtonElement>("[data-zoom]").forEach((button) => {
  button.addEventListener("click", () => {
    if (!hasCapability("panZoom")) return;
    const action = button.dataset.zoom;
    if (action === "fit") renderer.resetCamera();
    else renderer.zoomAt(action === "in" ? 1.22 : 0.82);
    updateZoom();
  });
});

document.querySelector<HTMLButtonElement>("[data-theme-toggle]")?.addEventListener("click", () => queueMicrotask(() => { render(); inkLayer.refresh(); }));

document.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  if (target.matches("input, textarea, [contenteditable='true']")) return;
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && key === "z") {
    if (!hasCapability("history")) return;
    event.preventDefault();
    event.shiftKey ? redo() : undo();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && key === "c") {
    const items = formulaClipboardItems(objects, selection.ids);
    if (!items.length || !hasCapability("edit")) return;
    event.preventDefault();
    formulaClipboard = items;
    formulaPasteGeneration = 0;
    showToast(items.length > 1 ? "Формулы скопированы" : "Формула скопирована");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && key === "v") {
    event.preventDefault();
    pasteCopiedFormulas();
    return;
  }
  if (event.key === "Escape" && pendingFormula) {
    pendingFormula = null;
    showToast("Вставка формулы отменена");
    return;
  }
  if ((event.metaKey || event.ctrlKey) && key === "a") {
    if (!hasCapability("select")) return;
    event.preventDefault();
    selection.replace(objects.filter((object) => object.kind !== "frame").map((object) => object.id));
    render();
    return;
  }
  if (event.code === "Space" && hasCapability("panZoom")) { event.preventDefault(); spacePressed = true; }
  if ((event.key === "Delete" || event.key === "Backspace") && hasCapability("edit")) {
    if (inkTools.selectedIds.size) commitInk({ type: "remove", ids: [...inkTools.selectedIds] });
    else removeSelected();
  }
  if (key === "v" && !event.metaKey && !event.ctrlKey) setTool("select");
  if (key === "h") setTool("pan");
  if (key === "p") setTool("pen");
  if (key === "f") setTool("vector");
  if (key === "r") setTool("rope");
  if (key === "t") setTool("text");
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    if (key === "e") setTool("eraser");
    if (key === "l") setTool("lasso");
  }
});

document.addEventListener("keyup", (event) => {
  if (event.code === "Space") spacePressed = false;
});

document.querySelector("[data-open-collaboration]")?.addEventListener("click", () => {
  void shareLiveRoom();
});
document.querySelector("[data-copy-link]")?.addEventListener("click", () => {
  void copyShareLink();
});

function overlayPanGestureActive() {
  return shouldHandleOverlayPanGesture({
    tool: activeTool,
    touchBoard: isTouchBoardMode(),
    panZoom: hasCapability("panZoom"),
  });
}

function startPinchFromTouches() {
  const [a, b] = [...touchPoints.values()];
  if (!a || !b) return;
  pinchDistance = Math.hypot(b.x - a.x, b.y - a.y);
  pinchCenter = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  pointerStart = null;
  selectionBox = null;
  draftObject = null;
  cameraDrag = null;
  overlayGesture = idleOverlayGesture();
  overlayGestureTarget = null;
  inkTools.cancel();
  render();
}

function applyPinchFromTouches() {
  if (touchPoints.size < 2) return false;
  const [a, b] = [...touchPoints.values()];
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (pinchCenter) renderer.panBy(center.x - pinchCenter.x, center.y - pinchCenter.y);
  if (pinchDistance > 0) renderer.zoomAt(distance / pinchDistance, center.x, center.y);
  pinchDistance = distance;
  pinchCenter = center;
  updateZoom();
  return true;
}

function releaseOverlayCapture(pointerId: number) {
  if (boardWorkspace.hasPointerCapture(pointerId)) boardWorkspace.releasePointerCapture(pointerId);
}

function focusOverlayTapTarget(target: Element | null) {
  const field = target instanceof HTMLElement
    ? (isOverlayTextField(target) ? target : target.closest("input, textarea, select"))
    : null;
  if (!(field instanceof HTMLElement) || field.hasAttribute("readonly") || field.hasAttribute("disabled")) return;
  field.focus();
}

function handleOverlayPointerDown(event: PointerEvent) {
  suppressOverlayClick = false;
  if (!isBoardOverlayTarget(event.target)) return;
  overlayTouchIds.add(event.pointerId);
  if (event.pointerType === "touch" && hasCapability("panZoom")) {
    touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touchPoints.size >= 2) {
      startPinchFromTouches();
      event.preventDefault();
      return;
    }
  }
  if (!overlayPanGestureActive() || event.button !== 0) return;
  overlayGesture = beginOverlayGesture(event.pointerId, event.clientX, event.clientY);
  overlayGestureTarget = event.target instanceof Element ? event.target : null;
  if (isOverlayTextField(event.target) || (event.target instanceof Element && event.target.closest("input, textarea, select"))) {
    event.preventDefault();
  }
  boardWorkspace.setPointerCapture(event.pointerId);
}

function handleOverlayPointerMove(event: PointerEvent) {
  const overlayOwned = overlayTouchIds.has(event.pointerId) || overlayGesture.pointerId === event.pointerId;
  if (!overlayOwned) return;
  if (event.pointerType === "touch" && hasCapability("panZoom") && touchPoints.has(event.pointerId)) {
    touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (applyPinchFromTouches()) return;
  }
  if (overlayGesture.pointerId !== event.pointerId) return;
  const previous = overlayGesture;
  overlayGesture = moveOverlayGesture(overlayGesture, event.pointerId, event.clientX, event.clientY);
  if (overlayGesture.phase !== "pan") return;
  if (previous.phase === "pending") {
    suppressOverlayClick = true;
    const field = overlayGestureTarget?.closest("input, textarea, select");
    if (field instanceof HTMLElement) field.blur();
  }
  renderer.panBy(event.clientX - previous.lastX, event.clientY - previous.lastY);
  cameraDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  updateZoom();
}

function handleOverlayPointerUp(event: PointerEvent) {
  if (!overlayTouchIds.has(event.pointerId) && overlayGesture.pointerId !== event.pointerId) return;
  overlayTouchIds.delete(event.pointerId);
  touchPoints.delete(event.pointerId);
  if (touchPoints.size < 2) { pinchDistance = 0; pinchCenter = null; }
  if (cameraDrag?.pointerId === event.pointerId && overlayGesture.phase === "pan") cameraDrag = null;
  if (event.type === "pointercancel") {
    overlayGesture = cancelOverlayGesture(overlayGesture, event.pointerId);
    overlayGestureTarget = null;
    releaseOverlayCapture(event.pointerId);
    return;
  }
  const ended = endOverlayGesture(overlayGesture, event.pointerId);
  overlayGesture = ended.state;
  if (ended.result === "tap") focusOverlayTapTarget(overlayGestureTarget);
  if (ended.result === "pan") suppressOverlayClick = true;
  overlayGestureTarget = null;
  releaseOverlayCapture(event.pointerId);
}

function handlePointerDown(event: PointerEvent) {
  suppressOverlayClick = false;
  finishTextEdit();
  snapGuides = [];
  if (event.pointerType === "touch" && hasCapability("panZoom")) {
    touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  const hit = renderer.hitAt(event.clientX, event.clientY);
  const targetId = hit.objectId;
  const capabilities = new Set([...embedConfig.capabilities].filter((capability) => hasCapability(capability)));
  const intent = pointerDownIntent({
    tool: activeTool,
    button: event.button,
    pointerType: event.pointerType,
    touchCount: event.pointerType === "touch" ? touchPoints.size : 0,
    spacePressed,
    capabilities,
    hit: { objectId: hit.objectId, handle: hit.handle || null, frameSimulate: hit.frameSimulate },
    objectKind: targetId ? scene.get(targetId)?.kind : null,
    detail: event.detail,
    editable: hasCapability("edit") && !simulationSceneLocked() && !(workspace && !workspace.editable()),
    shiftKey: event.shiftKey,
  });

  if (intent.type === "pinch-start") {
    startPinchFromTouches();
    return;
  }
  if (intent.type === "pan") {
    cameraDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    return;
  }
  if (intent.type === "ink") {
    if (!requireEditable()) return;
    placementPreview = null;
    if (inkTools.pointerDown(activeTool as InkToolName, event)) canvas.setPointerCapture(event.pointerId);
    return;
  }
  if (intent.type === "ignore") {
    if (event.button === 0 && (activeTool === "frame" || activeTool === "vector" || activeTool === "rope" || activeTool === "spring" || isPlacementTool(activeTool))) {
      requireEditable();
    }
    return;
  }
  if (attachmentFeedbackTimer !== undefined) {
    window.clearTimeout(attachmentFeedbackTimer);
    attachmentFeedbackTimer = undefined;
    activeAttachmentId = null;
  }
  const point = toBoardPoint(event);
  if (pendingFormula) {
    placePendingFormula(point);
    return;
  }
  placementPreview = null;
  pendingAutoFrame = null;
  pointerStart = point;
  canvas.setPointerCapture(event.pointerId);

  if (intent.type === "simulate-frame") {
    selection.replace([intent.frameId], intent.frameId);
    void toggleSimulation(intent.frameId);
    pointerStart = null;
    return;
  }

  if (intent.type === "open-formula" || intent.type === "open-solution") {
    selection.selectHit(intent.objectId, event.shiftKey);
    pointerStart = null;
    render();
    if (intent.type === "open-formula") openFormulaEditor(intent.objectId);
    else openSolutionConfig(intent.objectId);
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }

  if (intent.type === "select") {
    selection.selectHit(intent.objectId, intent.shift);
    selection.beginDrag(intent.objectId, intent.handle || null, objects, simulationSceneLocked() || !hasCapability("edit"));
    if (!intent.objectId) selectionBox = { start: point, end: point };
    render();
    return;
  }

  if (intent.type === "pointer") {
    sharedPointer = point;
    localPointerStroke += 1;
    appendPointerTrail("local", point, localPointerStroke);
    renderPointer();
    sendCursor(point, true, true);
    return;
  }

  if (!requireEditable()) {
    pointerStart = null;
    return;
  }

  if (activeTool === "frame") {
    let host = workspaceAt(point);
    if (host?.kind === "frame") {
      const parent = objects.find((object) => object.id === host?.parentId);
      if (parent?.kind === "solution-template") host = parent;
    }
    const frameId = createId();
    let width = 720, height = 460, parentId: string | undefined;
    if (host?.kind === "solution-template") {
      const layout = normalizeTaskSolutionLayout(host.solutionLayout, finite(host.w, 1080), finite(host.h, 680));
      width = Math.max(320, Math.min(720, finite(host.w, 1080) - layout.givenWidth - (layout.siCollapsed ? 0 : layout.siWidth) - 36));
      height = 280;
      parentId = host.id;
    }
    commit(() => {
      objects.push({ id: frameId, kind: "frame", color: "#639bf2", label: parentId ? "Схема" : "Физическая модель", x: point.x, y: point.y, w: width, h: height, parentId, gravityEnabled: false });
      if (parentId) {
        syncSolutionFrameLayout(objects, parentId);
        alignAttachedTaskCard(objects, parentId);
      }
    });
    selection.replace([frameId], frameId);
    setTool("select");
    render();
    return;
  }

  if (activeTool === "solution-template") {
    const templateId = createId();
    commit(() => objects.push(createPlacementObject("solution-template", point, undefined, templateId)));
    selection.replace([templateId]);
    setTool("select");
    render();
    return;
  }

  const existingWorkspace = workspaceAt(point);
  const autoFrame = existingWorkspace ? null : objects.some((object) => object.kind === "frame") ? null : createDefaultFrame(point, createId());
  const placementHost = existingWorkspace || autoFrame;
  if (!placementHost) {
    showToast("Поместите объект внутрь физического фрейма или шаблона решения");
    return;
  }

  if (activeTool === "vector" || activeTool === "rope" || activeTool === "spring") {
    const body = activeTool === "vector" || activeTool === "rope" ? nearestBody(point, placementHost.id) : undefined;
    if (activeTool === "vector" && !body) {
      pointerStart = null;
      showToast("Сила должна начинаться на теле внутри фрейма");
      return;
    }
    pendingAutoFrame = autoFrame;
    const ropeSourceAnchor = activeTool === "rope" && body ? nearestBodyAnchor(body, point) : undefined;
    const start = body ? activeTool === "rope" && ropeSourceAnchor ? bodyAnchorPoint(body, ropeSourceAnchor) : { x: finite(body.x), y: finite(body.y) } : point;
    const frameId = scene.frameOf(body)?.id;
    const forceLabel = activeTool === "vector" ? activeForce || nextIndexedForceLabel(objects
      .filter((object) => object.kind === "vector" && (!frameId || scene.frameOf(object)?.id === frameId))
      .map((object) => object.label)) : undefined;
    draftObject = {
      id: createId(),
      kind: activeTool,
      color: activeTool === "vector" ? "#ffffff" : "#639bf2",
      label: forceLabel,
      forceRole: activeTool === "vector" ? forceRoleForLabel(forceLabel) : undefined,
      x1: start.x,
      y1: start.y,
      x2: point.x,
      y2: point.y,
      parentId: activeTool === "vector" ? body?.id || placementHost.id : placementHost.id,
      sourceId: activeTool === "rope" ? body?.id : undefined,
      sourceAnchor: ropeSourceAnchor,
      force: activeTool === "vector" ? vectorForce(start, point) : undefined,
      stiffness: activeTool === "spring" ? 20 : undefined,
    };
    renderPreview();
    return;
  }

  if (activeTool === "text") {
    const textHost = annotationHostAt(objects, point);
    if (!textHost) {
      if (templateAt(objects, point)) {
        showToast("Текст ставится во фрейм или в колонку «Решение»");
        pointerStart = null;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        return;
      }
    } else {
      const textId = createId();
      commit(() => {
        const object = createPlacementObject("text", point, textHost.id, textId);
        if (!object) return;
        objects.push(object);
        settleAnnotation(object);
      });
      selection.replace([textId]);
      setTool("select");
      pendingTextEditId = textId;
      render();
      return;
    }
  }

  if (isPlacementTool(activeTool)) {
    const placementTool = activeTool;
    commit(() => {
      if (autoFrame) objects.push(autoFrame);
      const object = createPlacementObject(placementTool, point, placementHost.id, createId());
      if (object) objects.push(object);
    });
    const placedId = objects.at(-1)?.id;
    selection.replace(placedId ? [placedId] : []);
    setTool("select");
    if (placementTool === "text" && placedId) pendingTextEditId = placedId;
    render();
  }
}

function handlePointerMove(event: PointerEvent) {
  if (event.pointerType === "touch" && hasCapability("panZoom") && touchPoints.has(event.pointerId)) {
    touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (applyPinchFromTouches()) return;
  }
  if (cameraDrag?.pointerId === event.pointerId) {
    renderer.panBy(event.clientX - cameraDrag.x, event.clientY - cameraDrag.y);
    cameraDrag.x = event.clientX;
    cameraDrag.y = event.clientY;
    updateZoom();
    return;
  }
  if (inkTools.active) {
    inkTools.pointerMove(event);
    return;
  }
  const point = toBoardPoint(event);
  if (!pointerStart && activeTool === "select") {
    const hover = renderer.hitAt(event.clientX, event.clientY);
    const nextHoveredId = hover.objectId && ["vector", "spring", "rope"].includes(scene.get(hover.objectId)?.kind || "") ? hover.objectId : null;
    if (nextHoveredId !== hoveredObjectId) {
      hoveredObjectId = nextHoveredId;
      render();
    }
    const hoverHandle = renderer.hitAt(event.clientX, event.clientY).handle || hover.handle;
    canvas.style.cursor = cursorForHandle(hoverHandle);
  }
  if (activeTool === "pointer") {
    sharedPointer = point;
    const drawing = Boolean(pointerStart);
    if (drawing) appendPointerTrail("local", point, localPointerStroke);
    sendCursor(point, drawing);
    renderPointer();
    return;
  }
  if (!pointerStart && isPlacementTool(activeTool)) {
    const previewHost = activeTool === "text" ? annotationHostAt(objects, point) : workspaceAt(point);
    placementPreview = createPlacementObject(activeTool, point, previewHost?.id, "placement-preview");
    render();
    return;
  }
  if (!pointerStart) return;

  if (activeTool === "select" && selectionBox && !selection.primaryId) {
    selectionBox.end = point;
    renderSelectionBox();
    return;
  }

  if (activeTool === "select" && selection.primaryId && selection.dragOriginal && selection.dragSceneOriginal) {
    const dx = point.x - pointerStart.x;
    const dy = point.y - pointerStart.y;
    if (!selection.moved && Math.hypot(dx, dy) > 2) {
      pushHistory();
      selection.markMoved(Math.hypot(dx, dy));
    }
    if (selection.moved) {
      objects = selection.restoreDragScene() || objects;
      scene = new PhysicsScene(objects);
      const object = objects.find((item) => item.id === selection.primaryId);
      if (object?.kind === "solution-template" && selection.handle === null && objects.find((item) => item.id === selection.dragOriginal?.parentId)?.kind === "task-card") object.parentId = undefined;
      snapGuides = [];
      if (object && selection.handle === "end" && ["vector", "spring", "rope"].includes(object.kind)) {
        if (object.kind === "vector") {
          const end = snapVectorEnd({ x: finite(object.x1), y: finite(object.y1) }, point, boardSettings.vectorAngleStep);
          object.x2 = end.x; object.y2 = end.y;
          object.force = vectorForce({ x: finite(object.x1), y: finite(object.y1) }, end);
        } else {
          const dragged = connectionDragPoint(object, selection.dragOriginal, "end", point);
          object.x2 = dragged.point.x; object.y2 = dragged.point.y;
          if (dragged.detached) {
            object.targetId = undefined;
            object.targetAnchor = undefined;
            object.targetFrameAnchor = undefined;
          }
        }
      } else if (object && selection.handle === "start" && ["spring", "rope"].includes(object.kind)) {
        const dragged = connectionDragPoint(object, selection.dragOriginal, "start", point);
        object.x1 = dragged.point.x; object.y1 = dragged.point.y;
        if (dragged.detached && object.kind === "rope") {
          object.sourceId = undefined;
          object.sourceAnchor = undefined;
          object.sourceFrameAnchor = undefined;
        } else if (dragged.detached && object.kind === "spring") {
          object.sourceFrameAnchor = undefined;
        }
      } else if (object && selection.handle?.startsWith("resize-")) {
        scene.entity(object).resize({ point, original: selection.dragOriginal, proportional: event.shiftKey, handle: selection.handle as ResizeHandle });
        if (object.kind === "frame") coupleEmbeddedFrameResize(objects, object.id, finite(selection.dragOriginal.h, 460));
        if (object.kind === "solution-template") {
          coupleSolutionTemplateResize(objects, object.id, finite(selection.dragOriginal.h, 680));
          alignAttachedTaskCard(objects, object.id);
        }
        if (object.kind === "text") {
          if (scene.frameOf(object)) constrainSelectedEntities();
          else clampSolutionAnnotations();
        }
      } else if (object?.kind === "solution-template" && (selection.handle === "given-width" || selection.handle === "si-width")) {
        const original = selection.dragOriginal;
        const width = finite(original.w, 1080), height = finite(original.h, 680);
        const left = finite(original.x) - width / 2;
        const layout = normalizeTaskSolutionLayout(original.solutionLayout, width, height);
        object.solutionLayout = normalizeTaskSolutionLayout(selection.handle === "given-width"
          ? { ...layout, givenWidth: point.x - left }
          : { ...layout, siWidth: point.x - left - layout.givenWidth }, width, height);
        syncSolutionFrameLayout(objects, object.id);
      } else if (object) {
        const movingIds = selection.topLevel(scene);
        const snapped = snapController.snapTranslation(scene, movingIds, dx, dy, 8 / renderer.scale);
        snapGuides = snapped.guides;
        scene.translate(movingIds, snapped.dx, snapped.dy);
        if (!selection.handle) reparentDraggedAnnotations();
        if (constrainSelectedEntities()) snapGuides = [];
        if (clampSolutionAnnotations()) snapGuides = [];
        const startedAttached = object.kind === "solution-template"
          && objects.find((item) => item.id === selection.dragOriginal?.parentId)?.kind === "task-card";
        if (!startedAttached && ["task-card", "solution-template"].includes(object.kind)
          && attachTaskCardNear(objects, object.id)) snapGuides = [];
      }
      render();
      sendBoardState();
    }
    return;
  }

  if ((activeTool === "vector" || activeTool === "rope" || activeTool === "spring") && draftObject) {
    if (draftObject.kind === "vector") {
      const end = snapVectorEnd({ x: finite(draftObject.x1), y: finite(draftObject.y1) }, point, boardSettings.vectorAngleStep);
      draftObject.x2 = end.x; draftObject.y2 = end.y;
      draftObject.force = vectorForce({ x: finite(draftObject.x1), y: finite(draftObject.y1) }, end);
    } else {
      const candidate = nearestAttachmentPoint(connectionAttachmentPoints(draftObject, "end"), point, 48);
      activeAttachmentId = candidate?.id || null;
      draftObject.x2 = candidate?.point.x ?? snap(point.x);
      draftObject.y2 = candidate?.point.y ?? snap(point.y);
    }
    renderPreview();
  }
}

function handlePointerUp(event: PointerEvent) {
  touchPoints.delete(event.pointerId);
  if (touchPoints.size < 2) { pinchDistance = 0; pinchCenter = null; }
  if (cameraDrag?.pointerId === event.pointerId) {
    cameraDrag = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }
  if (inkTools.active) {
    inkTools.pointerUp(event, event.type === "pointercancel");
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }
  if (!pointerStart) return;
  const point = toBoardPoint(event);

  if (activeTool === "select" && selectionBox && !selection.primaryId) {
    const bounds = normalizedBounds(selectionBox.start, selectionBox.end);
    if (Math.hypot(selectionBox.end.x - selectionBox.start.x, selectionBox.end.y - selectionBox.start.y) > 8) {
      selection.replace(scene.inside(bounds).map((object) => object.id));
    }
    selectionBox = null;
  } else if ((activeTool === "vector" || activeTool === "rope" || activeTool === "spring") && draftObject) {
    if (draftObject.kind === "vector") {
      const end = snapVectorEnd({ x: finite(draftObject.x1), y: finite(draftObject.y1) }, point, boardSettings.vectorAngleStep);
      draftObject.x2 = end.x;
      draftObject.y2 = end.y;
      draftObject.force = vectorForce({ x: finite(draftObject.x1), y: finite(draftObject.y1) }, end);
    } else {
      draftObject.x2 = point.x;
      draftObject.y2 = point.y;
    }
    const length = Math.hypot((draftObject.x2 || 0) - (draftObject.x1 || 0), (draftObject.y2 || 0) - (draftObject.y1 || 0));
    if (length > 12) {
      let attached = false;
      if (draftObject.kind === "spring") {
        attached = attachSpringEndpoint(draftObject, { x: finite(draftObject.x1), y: finite(draftObject.y1) }, "start") || attached;
        attached = attachSpringEndpoint(draftObject, point, "end") || attached;
      }
      if (draftObject.kind === "rope") {
        attached = attachRopeEndpoint(draftObject, { x: finite(draftObject.x1), y: finite(draftObject.y1) }, "start") || attached;
        attached = attachRopeEndpoint(draftObject, point, "end") || attached;
        routeRopeThroughNearestPulley(draftObject);
      }
      pushHistory();
      if (pendingAutoFrame) objects.push(pendingAutoFrame);
      objects.push(draftObject);
      scene = new PhysicsScene(objects);
      selection.replace([draftObject.id], draftObject.id);
      saveAndSync();
      if (attached) showAttachmentFeedback();
    }
    pendingAutoFrame = null;
    draftObject = null;
    setTool("select");
  } else if (activeTool === "select" && selection.moved) {
    const selected = scene.get(selection.primaryId);
    let attached = false;
    if (selected?.kind === "spring" && (selection.handle === "start" || selection.handle === "end")) attached = attachSpringEndpoint(selected, point, selection.handle);
    if (selected?.kind === "rope" && (selection.handle === "start" || selection.handle === "end")) {
      attached = attachRopeEndpoint(selected, point, selection.handle);
      routeRopeThroughNearestPulley(selected);
    }
    if (attached) showAttachmentFeedback();
    if (selected?.kind === "ink-group" && selection.handle === null) reattachInkGroup(selected);
    const wasAttachedSolution = selection.handle === null && selected?.kind === "solution-template"
      && objects.find((object) => object.id === selection.dragOriginal?.parentId)?.kind === "task-card";
    if (wasAttachedSolution) detachSolutionFromTask(objects, selected?.id || "");
    const detached = Boolean(wasAttachedSolution);
    if (!detached && selected && ["task-card", "solution-template"].includes(selected.kind)) attachTaskCardNear(objects, selected.id);
    saveAndSync();
  } else if (activeTool === "pointer") {
    sharedPointer = point;
    sendCursor(point, false);
  }

  const createdTextId = pendingTextEditId;
  pendingTextEditId = null;
  const editTextId = activeTool === "select"
    && event.type === "pointerup"
    && !event.shiftKey
    && !selection.moved
    && !selection.handle
    && selection.ids.size === 1
    && scene.get(selection.primaryId)?.kind === "text"
    ? selection.primaryId
    : null;
  const editPoint = point;

  pointerStart = null;
  if (attachmentFeedbackTimer === undefined) activeAttachmentId = null;
  canvas.style.cursor = "";
  snapGuides = [];
  selection.endDrag();
  render();
  if (createdTextId) beginTextEdit(createdTextId, "end");
  else if (editTextId && textEditor.id !== editTextId) beginTextEdit(editTextId, editPoint);
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
}

function render() {
  syncAllSolutionFrameLayouts(objects);
  for (const template of objects.filter((object) => object.kind === "solution-template")) alignAttachedTaskCard(objects, template.id);
  anchorForces();
  syncFormulaOverlay();
  syncTaskSolutionOverlay();
  syncInkLayer();
  const selectedConnection = draftObject && ["spring", "rope"].includes(draftObject.kind)
    ? draftObject
    : scene.get(selection.primaryId);
  const draggedEndpoint = draftObject && selectedConnection === draftObject
    ? "end"
    : pointerStart && (selection.handle === "start" || selection.handle === "end") ? selection.handle : undefined;
  const endpointPoint = selectedConnection && draggedEndpoint === "start"
    ? { x: finite(selectedConnection.x1), y: finite(selectedConnection.y1) }
    : selectedConnection && draggedEndpoint === "end"
      ? { x: finite(selectedConnection.x2), y: finite(selectedConnection.y2) }
      : undefined;
  const visibleAttachmentPoints = selectedConnection && ["spring", "rope"].includes(selectedConnection.kind)
    ? connectionAttachmentPoints(selectedConnection, draggedEndpoint).filter((attachment) =>
      activeAttachmentId === attachment.id || Boolean(endpointPoint && Math.hypot(attachment.point.x - endpointPoint.x, attachment.point.y - endpointPoint.y) <= 76))
    : [];
  renderer.render({
    objects,
    selectedIds: new Set(selection.ids),
    hoveredObjectId,
    attachmentPoints: visibleAttachmentPoints,
    activeAttachmentId,
    draftObject: draftObject || placementPreview,
    selectionBox,
    snapGuides,
    localCursor: activeTool === "pointer" ? sharedPointer : null,
    localCursorLabel: participantLabel(presence.participants().find((p) => p.id === "local")),
    localTrail: visiblePointerTrail(localPointerTrail),
    remotes: remoteFrame().remotes,
    simulatingFrameId: simulating ? simulatingFrameId : null,
    computedForces: matterEngine?.computedForces() || [],
    motionTelemetry: matterEngine?.motionTelemetry() || [],
    showFrameSimulationControls: hasCapability("simulate"),
    editingTextId: textEditor.id,
  });
  syncTextEditor();
  fieldPreview.render();
  renderer.setTool(activeTool);
  updateInspector();
  updateContextPanel();
  updateEditingAvailability();
}

function anchorForces() {
  for (const force of objects.filter((object) => object.kind === "vector")) {
    const body = scene.get(force.parentId);
    if (!scene.isBody(body)) continue;
    force.x1 = finite(body.x);
    force.y1 = finite(body.y);
  }
  for (const spring of objects.filter((object) => object.kind === "spring" && object.targetId)) {
    const body = scene.get(spring.targetId);
    if (!scene.isBody(body)) { spring.targetId = undefined; continue; }
    const anchor = spring.targetAnchor ? bodyAnchorPoint(body, spring.targetAnchor) : { x: finite(body.x), y: finite(body.y) };
    spring.x2 = anchor.x;
    spring.y2 = anchor.y;
  }
  for (const spring of objects.filter((object) => object.kind === "spring" && object.sourceFrameAnchor)) {
    const frame = scene.frameOf(spring);
    if (!frame) { spring.sourceFrameAnchor = undefined; continue; }
    const anchor = frameAnchorPoint(frame, spring.sourceFrameAnchor!);
    spring.x1 = anchor.x; spring.y1 = anchor.y;
  }
  for (const rope of objects.filter((object) => object.kind === "rope")) {
    const frame = scene.frameOf(rope);
    const source = scene.get(rope.sourceId);
    const target = scene.get(rope.targetId);
    if (rope.sourceId && !scene.isBody(source)) rope.sourceId = undefined;
    else if (scene.isBody(source)) {
      const anchor = rope.sourceAnchor ? bodyAnchorPoint(source, rope.sourceAnchor) : { x: finite(source.x), y: finite(source.y) };
      rope.x1 = anchor.x; rope.y1 = anchor.y;
    }
    else if (rope.sourceFrameAnchor && frame) {
      const anchor = frameAnchorPoint(frame, rope.sourceFrameAnchor);
      rope.x1 = anchor.x; rope.y1 = anchor.y;
    }
    if (rope.targetId && !scene.isBody(target)) rope.targetId = undefined;
    else if (scene.isBody(target)) {
      const anchor = rope.targetAnchor ? bodyAnchorPoint(target, rope.targetAnchor) : { x: finite(target.x), y: finite(target.y) };
      rope.x2 = anchor.x; rope.y2 = anchor.y;
    }
    else if (rope.targetFrameAnchor && frame) {
      const anchor = frameAnchorPoint(frame, rope.targetFrameAnchor);
      rope.x2 = anchor.x; rope.y2 = anchor.y;
    }
    if (rope.pulleyId && scene.get(rope.pulleyId)?.kind !== "pulley") rope.pulleyId = undefined;
  }
}

function renderSelectionBox() {
  render();
}

function normalizedBounds(a: Point, b: Point): Bounds {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

function constrainSelectedEntities() {
  let adjusted = false;
  for (const id of selection.topLevel(scene)) {
    const object = scene.get(id);
    const frame = scene.frameOf(object);
    if (!object || !frame || object.kind === "frame") continue;
    const frameBounds = scene.entity(frame).bounds();
    const entity = scene.entity(object);
    if (object.kind === "vector") {
      const before = { x: finite(object.x2), y: finite(object.y2) };
      object.x2 = clamp(before.x, frameBounds.left + 12, frameBounds.right - 12);
      object.y2 = clamp(before.y, frameBounds.top + 54, frameBounds.bottom - 12);
      adjusted ||= object.x2 !== before.x || object.y2 !== before.y;
      continue;
    }
    const bounds = entity.bounds();
    let dx = 0, dy = 0;
    if (bounds.left < frameBounds.left) dx = frameBounds.left - bounds.left;
    if (bounds.right > frameBounds.right) dx = frameBounds.right - bounds.right;
    if (bounds.top < frameBounds.top + 48) dy = frameBounds.top + 48 - bounds.top;
    if (bounds.bottom > frameBounds.bottom) dy = frameBounds.bottom - bounds.bottom;
    if (dx || dy) {
      adjusted = true;
      scene.translate([object.id], dx, dy);
    }
    if (["block", "ball"].includes(object.kind)) {
      const before = { x: finite(object.x), y: finite(object.y) };
      const next = scene.attachBodyToSurface(object, before);
      const snapDx = next.x - before.x, snapDy = next.y - before.y;
      adjusted ||= Boolean(snapDx || snapDy);
      scene.translate([object.id], snapDx, snapDy);
      if (object.kind === "block") object.angle = next.angle;
    }
  }
  return adjusted;
}

function renderPreview() {
  render();
}

function updateInspector() {
  const selected = objects.find((item) => item.id === selection.primaryId);
  const multiple = selection.ids.size > 1;
  if (selectionEmpty) {
    selectionEmpty.hidden = Boolean(selected);
    selectionEmpty.textContent = "Выберите объект, чтобы изменить подпись и цвет.";
  }
  if (selectionFields) selectionFields.hidden = !selected;
  document.querySelectorAll<HTMLElement>("[data-single-selection]").forEach((element) => { element.hidden = multiple; });
  if (selectionSummary) {
    selectionSummary.hidden = !multiple;
    selectionSummary.textContent = multiple ? `Выбрано объектов: ${selection.ids.size}. Можно переместить группу, изменить общий цвет или удалить её.` : "";
  }
  if (selectionDelete) selectionDelete.textContent = multiple ? `Удалить выбранные (${selection.ids.size})` : "Удалить объект";
  if (labelInput && selected) {
    labelInput.value = selected.kind === "formula" ? selected.text || "" : selected.label || "";
    labelInput.maxLength = selected.kind === "formula" ? MAX_FORMULA_SOURCE_LENGTH : selected.kind === "task-card" ? 160 : 24;
    labelInput.placeholder = selected.kind === "formula" ? "Например, E_k = \\frac{mv^2}{2}" : selected.kind === "task-card" ? "Название задачи" : "Например, F1";
  }
  if (labelCaption) labelCaption.textContent = selected?.kind === "formula" ? "Исходник LaTeX" : selected?.kind === "task-card" ? "Название" : "Подпись";
  if (editFormulaButton) editFormulaButton.hidden = multiple || selected?.kind !== "formula";
  if (editSolutionTemplateButton) editSolutionTemplateButton.hidden = multiple || selected?.kind !== "solution-template";
  if (ungroupInkButton) ungroupInkButton.hidden = multiple || selected?.kind !== "ink-group";
  if (properties) properties.innerHTML = selected && !multiple ? inspectorFields(selected) : "";
  properties?.querySelectorAll<HTMLInputElement>("[data-property]").forEach((input) => input.addEventListener("change", () => {
    if (!selection.primaryId) return;
    commit(() => {
      const object = objects.find((item) => item.id === selection.primaryId);
      if (!object) return;
      const property = input.dataset.property || "";
      const originalHeight = finite(object.h, object.kind === "solution-template" ? 680 : 460);
      if (scene.entity(object).applyNumericProperty(property, Number(input.value))) {
        if (object.kind === "frame") coupleEmbeddedFrameResize(objects, object.id, originalHeight);
        if (object.kind === "solution-template") {
          if (property === "h") coupleSolutionTemplateResize(objects, object.id, originalHeight);
          else syncSolutionFrameLayout(objects, object.id);
          alignAttachedTaskCard(objects, object.id);
        }
        constrainSelectedEntities();
      }
    });
  }));
  const frame = controlledSimulationFrame();
  if (gravityInput) gravityInput.checked = Boolean(frame?.gravityEnabled);
  if (simulationState) simulationState.textContent = simulatingFrameId === frame?.id && simulating ? "идёт" : simulatingFrameId === frame?.id && simulationPaused ? "пауза" : frame ? "готов" : "выберите фрейм";
  setSimulationButtonText(simulatingFrameId === frame?.id && simulating ? "❚❚ Пауза" : simulatingFrameId === frame?.id && simulationPaused ? "▷ Продолжить" : "▷ Запустить выбранный");
  setSimulationStepEnabled(Boolean(frame) && !simulating);
}

function updateContextPanel() {
  if (!contextPanel) return;
  const selected = scene.get(selection.primaryId);
  const state = contextPanelState({
    hasSelection: selection.ids.size > 0 && Boolean(selected),
    primaryKind: selected?.kind,
    activeTool,
    simulationActive: Boolean(matterEngine),
    canInspect: hasCapability("inspector"),
    canUseForces: hasCapability("forces"),
    canSimulate: hasCapability("simulate"),
  });

  if (inspectorPanelSection) inspectorPanelSection.hidden = !state.inspector;
  if (forcePanelSection) forcePanelSection.hidden = !state.forces;
  if (simulationPanelSection) simulationPanelSection.hidden = !state.simulation;
  contextPanel.classList.toggle("is-open", state.open);
  contextPanel.setAttribute("aria-hidden", String(!state.open));
  contextPanel.inert = !state.open;
}

function selectedFrame() {
  return scene.frameOf(scene.get(selection.primaryId)) || (embedConfig.embedded ? objects.find((object) => object.kind === "frame") : undefined);
}

function controlledSimulationFrame() {
  if (matterEngine && simulatingFrameId) {
    const activeFrame = scene.get(simulatingFrameId);
    if (activeFrame?.kind === "frame") return activeFrame;
  }
  return selectedFrame();
}

function selectedWorkspace() {
  let object = scene.get(selection.primaryId);
  const visited = new Set<string>();
  while (object && !visited.has(object.id)) {
    if (object.kind === "frame" || object.kind === "solution-template") return object;
    visited.add(object.id);
    object = scene.get(object.parentId);
  }
  return undefined;
}

function simulationSceneLocked() {
  return Boolean(matterEngine);
}

function isInspectionTool(tool: string) {
  return ["select", "pan", "pointer"].includes(tool);
}

function requireEditable() {
  if (workspace && !workspace.editable()) { showToast("Редактирование недоступно. Проверьте статус сохранения и права доступа."); return false; }
  if (!simulationSceneLocked()) return true;
  showToast("Сбросьте симуляцию перед редактированием сцены");
  render();
  return false;
}

function updateEditingAvailability() {
  const locked = simulationSceneLocked() || Boolean(workspace && !workspace.editable());
  app.dataset.simulationLocked = String(locked);
  toolButtons.forEach((button) => { button.disabled = locked && !isInspectionTool(button.dataset.tool || ""); });
  document.querySelectorAll<HTMLButtonElement>("[data-action], [data-force], [data-formula], [data-template], [data-open-tasks]").forEach((button) => { button.disabled = locked; });
  if (workspace?.liveRequested) {
    document.querySelectorAll<HTMLButtonElement>("[data-simulation]").forEach((button) => {
      button.disabled = true; button.title = "Пока недоступно в совместной сессии";
    });
    // Отмена и повтор в сессии работают, но откатывают только собственные правки.
    document.querySelectorAll<HTMLButtonElement>("[data-action='undo'], [data-action='redo']").forEach((button) => {
      button.disabled = locked; button.title = button.dataset.action === "undo" ? "Отменить свою правку" : "Повторить свою правку";
    });
  }
  selectionFields?.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, button").forEach((control) => { control.disabled = locked || !hasCapability("edit"); });
  if (gravityInput) gravityInput.disabled = locked || !selectedFrame() || !hasCapability("edit");
}

function setTool(tool: string) {
  pendingFormula = null;
  const capability = capabilityForTool(tool);
  if (capability && !hasCapability(capability)) return;
  if (simulationSceneLocked() && !isInspectionTool(tool)) {
    showToast("Сбросьте симуляцию перед редактированием сцены");
    return;
  }
  if (tool !== activeTool) inkTools.cancel();
  if (tool !== "pen") setPenPopoverOpen(false);
  overlayGesture = idleOverlayGesture();
  overlayGestureTarget = null;
  overlayTouchIds.clear();
  activeTool = tool;
  if (tool !== "lasso") inkTools.clearSelection();
  if (tool !== "select") hoveredObjectId = null;
  canvas.style.cursor = "";
  placementPreview = null;
  snapGuides = [];
  toolButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.tool === tool));
  syncToolMoreToggle();
  renderer.setTool(tool);
  boardWorkspace.toggleAttribute("data-overlay-pass", overlayPassesPointer(tool, isTouchBoardMode()));
  boardWorkspace.dataset.boardTool = tool;
  updateContextPanel();
}

function commit(change: () => void) {
  if (!requireEditable()) return false;
  pushHistory();
  change();
  scene = new PhysicsScene(objects);
  saveAndSync();
  render();
  return true;
}

function pushHistory(kind: Exclude<UndoKind, "ink"> = "scene") {
  history.push(objects);
  undoLog.push(kind);
}

/** Отмена и повтор идут по общему журналу: сцена и чернила откатываются в том порядке, в котором менялись. */
function stepHistory(direction: "undo" | "redo") {
  if (!hasCapability("history")) return;
  if (!requireEditable()) return;
  if (workspace?.liveRequested) {
    const result = (groupLive ?? savedLive)?.stepHistory(direction);
    if (result === "empty") showToast(direction === "undo" ? "Нечего отменять" : "Нечего повторять");
    else if (result === "conflict") showToast("Не получилось: этот объект уже изменил другой участник. Нажмите ещё раз, чтобы отменить предыдущую правку.");
    else if (result === "done") updateContextPanel();
    else showToast("Отмена доступна после подключения к сессии");
    return;
  }
  for (let guard = 0; guard < 1000; guard++) {
    const kind = direction === "undo" ? undoLog.undo() : undoLog.redo();
    if (!kind) return;
    let sceneChanged = false;
    let inkOp: InkOp | null = null;
    if (kind !== "ink") {
      const state = direction === "undo" ? history.undo(objects) : history.redo(objects);
      if (state) {
        objects = normalizeObjects(state);
        scene = new PhysicsScene(objects);
        selection.clear();
        sceneChanged = true;
      }
    }
    if (kind !== "scene") inkOp = direction === "undo" ? inkHistory.undo(inkStore) : inkHistory.redo(inkStore);
    if (!sceneChanged && !inkOp) {
      if (direction === "undo") undoLog.discardUndone(); else undoLog.discardRedone();
      continue;
    }
    if (inkOp) afterInkChange(inkOp);
    if (sceneChanged) saveAndSync();
    render();
    return;
  }
}

function undo() { stepHistory("undo"); }
function redo() { stepHistory("redo"); }

function removeSelected() {
  if (!hasCapability("edit")) return;
  if (!selection.ids.size) return;
  if (!requireEditable()) return;
  commit(() => {
    objects = scene.remove(new Set(selection.ids));
    selection.clear();
  });
}

function clearBoard() {
  if (!hasCapability("clear")) return;
  if (!objects.length && !inkStore.size) return;
  if (!requireEditable()) return;
  let inkOp: InkOp | null = null;
  if (inkStore.size) {
    const op: InkOp = { type: "remove", ids: inkStore.all().map((stroke) => stroke.id) };
    const inverse = inkStore.apply(op);
    if (inverse) {
      inkHistory.record(op, inverse);
      inkOp = op;
    }
  }
  pushHistory(inkOp ? "both" : "scene");
  objects = [];
  selection.clear();
  stopSimulation(false);
  scene = new PhysicsScene(objects);
  saveAndSync();
  if (inkOp) afterInkChange(inkOp);
  render();
  showToast("Доска очищена. Отменить можно через Ctrl/⌘ + Z");
}

function inspectorFields(object: BoardObject) {
  const embeddedFrame = object.kind === "frame" && scene.get(object.parentId)?.kind === "solution-template";
  return scene.entity(object).inspectorFields()
    .filter(({ property }) => !["w", "h", "r", "scale"].includes(property) && (!embeddedFrame || property !== "w"))
    .map(({ label, property, value, min, max, step }) => `<label class="property-field"><span>${label}</span><input data-property="${property}" type="number" step="${step}" min="${min}" max="${max}" value="${value}" /></label>`).join("");
}

function cursorForHandle(handle: string | null) {
  if (handle === "start" || handle === "end") return "grab";
  if (handle === "given-width" || handle === "si-width" || handle === "resize-e" || handle === "resize-w") return "ew-resize";
  if (handle === "resize-n" || handle === "resize-s") return "ns-resize";
  if (handle === "resize-ne" || handle === "resize-sw") return "nesw-resize";
  if (handle === "resize-nw" || handle === "resize-se") return "nwse-resize";
  return "";
}

function workspaceAt(point: Point) {
  return [...objects].sort((a, b) => Number(a.kind === "solution-template") - Number(b.kind === "solution-template")).find((object) => {
    if (!['frame', 'solution-template'].includes(object.kind)) return false;
    const fallbackWidth = object.kind === "frame" ? 720 : 1080;
    const fallbackHeight = object.kind === "frame" ? 460 : 680;
    return Math.abs(point.x - finite(object.x)) < finite(object.w, fallbackWidth) / 2 && Math.abs(point.y - finite(object.y)) < finite(object.h, fallbackHeight) / 2;
  });
}

function boardCenter(): Point {
  const bounds = canvas.getBoundingClientRect();
  return renderer.toWorldPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
}


function snap(value: number) { return Math.round(value / 12) * 12; }
function vectorForce(start: Point, end: Point) { return Math.round((Math.hypot(end.x - start.x, end.y - start.y) / 32) * forceUnit * 10) / 10; }

/** Кадр чужого присутствия: курсоры, следы, предпросмотр штрихов и пузыри ввода. */
function remoteFrame() {
  // Парный режим: имя собеседника приходит из presence-сообщений, цвет собеседника прежний (оранжевый).
  if (!groupLive) remotes.setPeer({ name: participantLabel(presence.participants().find((p) => p.id === "remote")), color: "#ff401c" });
  const camera = renderer.cameraTransform;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  return remotes.frame({ isOutside: (point) => { const x = point.x * camera.scale + camera.x, y = point.y * camera.scale + camera.y; return x < 0 || y < 0 || x > width || y > height; } });
}

function renderPointer() {
  const frame = remoteFrame();
  renderer.renderPointers({
    localCursor: activeTool === "pointer" ? sharedPointer : null,
    localCursorLabel: participantLabel(presence.participants().find((p) => p.id === "local")),
    localTrail: visiblePointerTrail(localPointerTrail),
    remotes: frame.remotes,
  });
  inkLayer.setRemoteLives(frame.inks.map((ink) => ({ id: String(ink.slot), points: ink.points, color: ink.color })));
  fieldPreview.setRemotes(frame.fields);
  if (frame.animating || remotes.active) schedulePointerFrame();
}

function schedulePointerFrame() { if (!pointerTrailFrame) pointerTrailFrame = requestAnimationFrame(animatePointerTrails); }

function appendPointerTrail(_target: "local", point: Point, strokeId: number) {
  const trail = localPointerTrail;
  const previous = trail.at(-1);
  if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 2) return;
  trail.push({ ...point, createdAt: performance.now(), strokeId });
  if (trail.length > 140) trail.splice(0, trail.length - 140);
  schedulePointerFrame();
}

function animatePointerTrails() {
  pointerTrailFrame = 0;
  const cutoff = performance.now() - 1200;
  localPointerTrail = localPointerTrail.filter((point) => point.createdAt > cutoff);
  renderPointer();
  if (localPointerTrail.length) schedulePointerFrame();
}

function visiblePointerTrail(trail: TimedPointerPoint[]) {
  const now = performance.now();
  return trail.map(({ x, y, createdAt, strokeId }, index) => ({
    x,
    y,
    opacity: clamp(1 - (now - createdAt) / 1200, 0, 1),
    breakBefore: index === 0 || trail[index - 1].strokeId !== strokeId,
  }));
}

function insertTemplate(template: string) {
  if (!requireEditable()) return;
  let workspace = selectedWorkspace();
  if (!workspace) {
    if (objects.some((item) => item.kind === "solution-template" || item.kind === "frame")) {
      showToast("Выделите холст");
      return;
    }
    workspace = createDefaultFrame(boardCenter(), createId());
  }
  const workspaceIsNew = !objects.some((object) => object.id === workspace.id);
  const layout = workspace.kind === "solution-template" ? normalizeTaskSolutionLayout(workspace.solutionLayout, finite(workspace.w, 1080), finite(workspace.h, 680)) : null;
  const x = finite(workspace.x) + (layout ? (layout.givenWidth + (layout.siCollapsed ? 0 : layout.siWidth)) / 2 : 0), y = finite(workspace.y);
  const movablePulleyId = createId();
  const movableRopeLength = Math.hypot(120, 120) * 2;
  const presets: Record<string, Partial<BoardObject>[]> = {
    "rough-surface": [{ kind: "surface", color: "#ffffff", x, y: y + 120, w: 380, friction: .3, staticFriction: .4, angle: 0 }],
    incline: [{ kind: "surface", color: "#ffffff", x, y: y + 120, w: 380, friction: 0, staticFriction: 0, angle: -25 }],
    "movable-pulley": [
      { id: movablePulleyId, kind: "pulley", color: "#ff401c", label: "m", x, y, r: 48, movable: true, mass: 1, restitution: .15, airResistance: .01, velocity: { x: 0, y: 0 } },
      { kind: "rope", color: "#639bf2", x1: x - 120, y1: y - 120, x2: x + 120, y2: y - 120, pulleyId: movablePulleyId, restLength: movableRopeLength },
    ],
    dipole: [{ kind: "dipole", color: "#639bf2", x, y }],
    "two-bodies": [{ kind: "block", color: "#639bf2", label: "m₁", x: x - 120, y, w: 120, h: 80, mass: 1, velocity: { x: 0, y: 0 } }, { kind: "block", color: "#639bf2", label: "m₂", x: x + 120, y, w: 120, h: 80, mass: 1, velocity: { x: 0, y: 0 } }],
    atom: [{ kind: "atom", color: "#639bf2", x, y, protons: 6, neutrons: 6, electrons: 6 }],
    orbit: [{ kind: "orbit", color: "#639bf2", x, y }],
    container: [{ kind: "container", color: "#639bf2", x, y, w: 300, h: 180, temperature: 20 }],
  };
  commit(() => {
    if (workspaceIsNew) objects.push(workspace);
    (presets[template] || []).forEach((preset) => objects.push({ id: createId(), color: "#ffffff", parentId: workspace.id, ...preset } as BoardObject));
  });
  selection.replace(objects.at(-1)?.id ? [objects.at(-1)!.id] : []);
}

function attachTask(taskId: string, mode: TaskPlacementMode) {
  if (!taskId || !requireEditable()) return;
  void (async () => {
    let scene: BoardDocument | null = null;
    let statement: string | undefined;
    let title: string | undefined;
    let sceneKind: "friction-spring" | "momentum-skater-recoil" | "statement" | null | undefined;
    try {
      const account = getAccount();
      await account.init();
      const repo = createBankRepository(account.client, import.meta.env.BASE_URL);
      const item = await repo.get(taskId);
      scene = await repo.scene(taskId);
      statement = item?.statement;
      title = item?.title;
      sceneKind = item?.sceneKind;
    } catch { /* snapshot or catalog fallback */ }
    const prepared = objectsForCatalogItem(taskId, { mode, idFactory: createId, scene, statement, title, sceneKind });
    if (!prepared.length) return;
    const placed = cloneTaskGroup(prepared, boardCenter(), createId);
    const added = commit(() => { objects.push(...placed); });
    if (!added) return;
    const cardId = placed.find((object) => object.kind === "task-card")?.id ?? placed[0]?.id;
    if (cardId) selection.replace([cardId], cardId);
    tasksDialog?.close();
    showToast(mode === "template" ? "Условие и шаблон решения" : "Задание добавлено с подсказками");
    render();
  })();
}

function toBoardPoint(event: PointerEvent | WheelEvent): Point {
  return renderer.toWorldPoint(event.clientX, event.clientY);
}

function nearestBody(point: Point, frameId: string, maxDistance = 95) {
  let best: BoardObject | undefined; let distance = maxDistance;
  for (const object of objects) {
    if (!scene.isBody(object) || !scene.belongsToFrame(object, frameId)) continue;
    const bounds = scene.entity(object).bounds();
    const dx = Math.max(bounds.left - point.x, 0, point.x - bounds.right);
    const dy = Math.max(bounds.top - point.y, 0, point.y - bounds.bottom);
    const next = Math.hypot(dx, dy);
    if (next < distance) { best = object; distance = next; }
  }
  return best;
}

function connectionAttachmentPoints(connection: BoardObject, endpoint?: "start" | "end"): AttachmentPoint[] {
  const frame = scene.frameOf(connection) || (pendingAutoFrame?.id === connection.parentId ? pendingAutoFrame : undefined);
  if (!frame) return [];
  const bodies = objects.filter((object) => scene.isBody(object) && scene.belongsToFrame(object, frame.id));
  const points = attachmentPoints(frame, bodies);
  if (connection.kind === "rope") {
    const otherBodyId = endpoint === "start" ? connection.targetId : endpoint === "end" ? connection.sourceId : undefined;
    return otherBodyId ? points.filter((candidate) => candidate.ownerKind !== "body" || candidate.ownerId !== otherBodyId) : points;
  }
  if (connection.kind !== "spring") return points;
  if (endpoint === "start") return points.filter((candidate) => candidate.ownerKind === "frame");
  if (endpoint === "end") return points.filter((candidate) => candidate.ownerKind === "body");
  return points;
}

function connectionDragPoint(connection: BoardObject, original: BoardObject, endpoint: "start" | "end", pointer: Point) {
  const originalPoint = endpoint === "start"
    ? { x: finite(original.x1), y: finite(original.y1) }
    : { x: finite(original.x2), y: finite(original.y2) };
  const candidates = connectionAttachmentPoints(connection, endpoint);
  const originalCandidate = nearestAttachmentPoint(candidates, originalPoint, 7);
  const storedAttachment = endpoint === "start"
    ? connection.kind === "rope" ? Boolean(original.sourceId || original.sourceFrameAnchor) : Boolean(original.sourceFrameAnchor)
    : Boolean(original.targetId || original.targetFrameAnchor);
  if ((storedAttachment || originalCandidate) && Math.hypot(pointer.x - originalPoint.x, pointer.y - originalPoint.y) < 34) {
    activeAttachmentId = originalCandidate?.id || null;
    return { point: originalPoint, detached: false };
  }
  const candidate = nearestAttachmentPoint(candidates, pointer, 48);
  if (candidate) activeAttachmentId = candidate.id;
  return { point: candidate?.point || { x: snap(pointer.x), y: snap(pointer.y) }, detached: true };
}

function attachSpringEndpoint(spring: BoardObject, point: Point, endpoint: "start" | "end") {
  const candidate = nearestAttachmentPoint(connectionAttachmentPoints(spring, endpoint), point, 58);
  if (endpoint === "start") {
    spring.sourceFrameAnchor = candidate?.ownerKind === "frame" ? candidate.anchor as FrameAnchor : undefined;
    if (candidate?.ownerKind === "frame") { spring.x1 = candidate.point.x; spring.y1 = candidate.point.y; }
  } else {
    spring.targetId = candidate?.ownerKind === "body" ? candidate.ownerId : undefined;
    spring.targetAnchor = candidate?.ownerKind === "body" ? candidate.anchor as BodyAnchor : undefined;
    if (candidate?.ownerKind === "body") { spring.x2 = candidate.point.x; spring.y2 = candidate.point.y; }
  }
  if (candidate) activeAttachmentId = candidate.id;
  spring.restLength = Math.max(1, Math.hypot(finite(spring.x2) - finite(spring.x1), finite(spring.y2) - finite(spring.y1)));
  return Boolean(candidate);
}

function attachRopeEndpoint(rope: BoardObject, point: Point, endpoint: "start" | "end") {
  let candidate: AttachmentPoint | undefined = nearestAttachmentPoint(connectionAttachmentPoints(rope, endpoint), point, 58);
  const otherId = endpoint === "start" ? rope.targetId : rope.sourceId;
  if (candidate?.ownerKind === "body" && candidate.ownerId === otherId) candidate = undefined;
  if (endpoint === "start") {
    rope.sourceId = candidate?.ownerKind === "body" ? candidate.ownerId : undefined;
    rope.sourceAnchor = candidate?.ownerKind === "body" ? candidate.anchor as BodyAnchor : undefined;
    rope.sourceFrameAnchor = candidate?.ownerKind === "frame" ? candidate.anchor as FrameAnchor : undefined;
    if (candidate) { rope.x1 = candidate.point.x; rope.y1 = candidate.point.y; }
  } else {
    rope.targetId = candidate?.ownerKind === "body" ? candidate.ownerId : undefined;
    rope.targetAnchor = candidate?.ownerKind === "body" ? candidate.anchor as BodyAnchor : undefined;
    rope.targetFrameAnchor = candidate?.ownerKind === "frame" ? candidate.anchor as FrameAnchor : undefined;
    if (candidate) { rope.x2 = candidate.point.x; rope.y2 = candidate.point.y; }
  }
  activeAttachmentId = candidate?.id || null;
  rope.restLength = Math.max(1, Math.hypot(finite(rope.x2) - finite(rope.x1), finite(rope.y2) - finite(rope.y1)));
  return Boolean(candidate);
}

function showAttachmentFeedback() {
  showToast("Крепление зафиксировано");
  navigator.vibrate?.(12);
  if (attachmentFeedbackTimer !== undefined) window.clearTimeout(attachmentFeedbackTimer);
  render();
  attachmentFeedbackTimer = window.setTimeout(() => {
    activeAttachmentId = null;
    attachmentFeedbackTimer = undefined;
    render();
  }, 360);
}

function routeRopeThroughNearestPulley(rope: BoardObject) {
  const start = { x: finite(rope.x1), y: finite(rope.y1) };
  const end = { x: finite(rope.x2), y: finite(rope.y2) };
  const directLength = Math.hypot(end.x - start.x, end.y - start.y);
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const candidates = objects
    .filter((object) => object.kind === "pulley" && object.parentId === rope.parentId)
    .map((pulley) => {
      const center = { x: finite(pulley.x), y: finite(pulley.y) };
      const routedLength = Math.hypot(center.x - start.x, center.y - start.y) + Math.hypot(end.x - center.x, end.y - center.y);
      return { pulley, routedLength, detour: routedLength - directLength, midpointDistance: Math.hypot(center.x - midpoint.x, center.y - midpoint.y) };
    })
    .filter((candidate) => candidate.detour <= 260 && candidate.midpointDistance <= 360)
    .sort((a, b) => a.detour - b.detour || a.midpointDistance - b.midpointDistance);
  const route = candidates[0];
  rope.pulleyId = route?.pulley.id;
  rope.restLength = Math.max(1, route?.routedLength ?? directLength);
}

async function toggleSimulation(frameId = controlledSimulationFrame()?.id) {
  if (!hasCapability("simulate")) return;
  const frame = scene.get(frameId);
  if (!frame || frame.kind !== "frame") {
    showToast("Выберите конкретный фрейм или тело внутри него");
    return;
  }
  if (simulating && simulatingFrameId === frame.id) {
    simulating = false;
    simulationPaused = true;
    cancelAnimationFrame(simulationFrame);
    simulationClock.reset();
    setSimulationButtonText("▷ Продолжить");
    setSimulationStepEnabled(true);
    if (simulationState) simulationState.textContent = "пауза";
    render();
    return;
  }
  if (simulationPaused && simulatingFrameId === frame.id && matterEngine) {
    simulating = true;
    simulationPaused = false;
    simulationClock.reset(performance.now());
    setSimulationButtonText("❚❚ Пауза");
    setSimulationStepEnabled(false);
    if (simulationState) simulationState.textContent = "идёт";
    simulationFrame = requestAnimationFrame(stepSimulation);
    render();
    return;
  }
  if (simulating) stopSimulation(false);
  if (simulationPaused) stopSimulation(false);
  if (!(await prepareSimulation(frame))) return;
  simulating = true;
  simulationPaused = false;
  simulationClock.reset(performance.now());
  setSimulationButtonText("❚❚ Пауза");
  setSimulationStepEnabled(false);
  if (simulationState) simulationState.textContent = "идёт";
  simulationFrame = requestAnimationFrame(stepSimulation);
  render();
}

async function prepareSimulation(frame: BoardObject) {
  setTool("select");
  selection.replace([frame.id], frame.id);
  simulatingFrameId = frame.id;
  simulationSnapshot = JSON.stringify(objects);
  try {
    const { MatterFrameEngine } = await import("./physics/matter-frame-engine");
    if (simulatingFrameId !== frame.id) return false;
    matterEngine = new MatterFrameEngine(frame, objects, Boolean(frame.gravityEnabled), boardSettings.physicsEpsilon);
    simulationClock.reset();
    return true;
  } catch {
    simulatingFrameId = null;
    simulationSnapshot = "";
    matterEngine = null;
    showToast("Не удалось загрузить физический движок");
    return false;
  }
}

async function advanceSimulationStep(frameId = controlledSimulationFrame()?.id) {
  if (!hasCapability("simulate")) return;
  const frame = scene.get(frameId);
  if (!frame || frame.kind !== "frame") {
    showToast("Выберите конкретный фрейм или тело внутри него");
    return;
  }
  if (simulating) {
    showToast("Сначала поставьте симуляцию на паузу");
    return;
  }
  if (!simulationPaused || simulatingFrameId !== frame.id || !matterEngine) {
    if (simulationPaused) stopSimulation(false);
    if (!(await prepareSimulation(frame))) return;
  }
  simulationPaused = true;
  matterEngine?.step(PHYSICS_STEP_MS);
  syncSimulationObjects();
  setSimulationButtonText("▷ Продолжить");
  setSimulationStepEnabled(true);
  if (simulationState) simulationState.textContent = "пауза · 1 шаг";
  render();
}

function stopSimulation(reset: boolean) {
  simulating = false;
  simulationPaused = false;
  cancelAnimationFrame(simulationFrame);
  simulationClock.reset();
  matterEngine = null;
  if (reset && simulationSnapshot) {
    objects = normalizeObjects(JSON.parse(simulationSnapshot));
    scene = new PhysicsScene(objects);
  }
  simulatingFrameId = null;
}

function resetSimulation() {
  if (!hasCapability("simulate")) return;
  stopSimulation(true);
  setSimulationButtonText("▷ Запустить");
  if (simulationState) simulationState.textContent = selectedFrame() ? "готов" : "выберите фрейм";
  render(); saveAndSync();
}

function setSimulationButtonText(text: string) {
  document.querySelectorAll<HTMLButtonElement>("[data-simulation='toggle']").forEach((button) => button.textContent = text);
}

function setSimulationStepEnabled(enabled: boolean) {
  document.querySelectorAll<HTMLButtonElement>("[data-simulation='step']").forEach((button) => { button.disabled = !enabled; });
}

function stepSimulation(now: number) {
  if (!simulating || !matterEngine || !simulatingFrameId) return;
  const steps = simulationClock.consume(now, boardSettings.simulationSpeed);
  for (let index = 0; index < steps; index += 1) matterEngine.step(PHYSICS_STEP_MS);
  if (steps > 0) syncSimulationObjects();
  render();
  simulationFrame = requestAnimationFrame(stepSimulation);
}

function syncSimulationObjects() {
  if (!matterEngine) return;
  for (const moved of matterEngine.sync()) {
    for (const force of scene.forcesFor(moved.object.id)) scene.entity(force).translate(moved.dx, moved.dy);
    for (const layer of objects) if (layer.kind === "ink-group" && layer.parentId === moved.object.id) scene.entity(layer).translate(moved.dx, moved.dy);
  }
}

function updateZoom() {
  if (zoomOutput) zoomOutput.value = `${Math.round(renderer.scale * 100)}%`;
  syncFormulaOverlay();
  syncTaskSolutionOverlay();
  syncInkLayer();
  syncTextEditor();
  fieldPreview.render(); renderPointer();
}

function hasCapability(capability: BoardEmbedCapability) {
  // Локальная симуляция пока не является совместной операцией; отмена в сессии идёт через SavedBoardLive.
  if (workspace?.liveRequested && capability === "simulate") return false;
  if (workspace && capability === "collaboration") return false;
  if (workspace && !workspace.editable() && !["panZoom", "select"].includes(capability)) return false;
  return embedConfig.capabilities.has(capability);
}

function applySimulationChrome() {
  const enabled = hasCapability("simulate");
  app.dataset.simulate = String(enabled);
  document.querySelectorAll<HTMLElement>("[data-simulation-chrome], [data-simulation-setting]").forEach((element) => {
    element.hidden = !enabled;
  });
  if (!enabled && simulationPanelSection) simulationPanelSection.hidden = true;
}

function applyEmbedConfiguration() {
  app.dataset.embed = String(embedConfig.embedded);
  app.dataset.embedChrome = embedConfig.chrome;
  applySimulationChrome();
  if (!embedConfig.embedded) return;

  const capabilityVisibility: Array<[string, BoardEmbedCapability]> = [
    ["[data-action='undo'], [data-action='redo']", "history"],
    ["[data-action='delete']", "edit"],
    ["[data-action='clear'], .mobile-clear-button", "clear"],
    ["[data-open-board-settings]", "settings"],
    ["[data-open-collaboration]", "collaboration"],
    ["[data-open-tasks]", "tasks"],
    ["[data-formula-capability]", "formulas"],
    ["[data-physics-capability]", "objects"],
    ["[data-panel-capability]", "inspector"],
    [".zoom-controls", "panZoom"],
    [".mobile-simulation-controls", "simulate"],
  ];
  for (const [selector, capability] of capabilityVisibility) {
    document.querySelectorAll<HTMLElement>(selector).forEach((element) => {
      const panelCapability = element.dataset.panelCapability as BoardEmbedCapability | undefined;
      element.hidden = !hasCapability(panelCapability || capability);
    });
  }
  toolButtons.forEach((button) => {
    const capability = capabilityForTool(button.dataset.tool || "");
    button.hidden = Boolean(capability && !hasCapability(capability));
  });
}

async function loadEmbeddedScene() {
  if (!embedConfig.sceneUrl && !embedConfig.taskId && !embedConfig.boardId) {
    showToast("Для встроенной доски не указана сцена, задача или сохранённая доска");
    return;
  }
  try {
    let scenePayload: unknown;
    if (embedConfig.boardId) {
      const account = getAccount();
      await account.init();
      if (!account.client) throw new Error("Для схемы домашней работы нужно войти в аккаунт");
      scenePayload = (await account.client.board(embedConfig.boardId)).document;
    } else if (embedConfig.taskId) {
      const account = getAccount();
      await account.init();
      const repo = createBankRepository(account.client, import.meta.env.BASE_URL);
      const item = await repo.get(embedConfig.taskId).catch(() => null);
      const scene = await repo.scene(embedConfig.taskId).catch(() => null);
      scenePayload = createTaskDocument(embedConfig.taskId, {
        mode: "guided",
        scene,
        statement: item?.statement,
        title: item?.title,
        sceneKind: item?.sceneKind ?? null,
      });
    } else {
      const url = new URL(embedConfig.sceneUrl!, window.location.href);
      if (url.origin !== window.location.origin) throw new Error("JSON встроенной доски должен находиться на том же сайте");
      const response = await fetch(url, { credentials: "same-origin" });
      if (!response.ok) throw new Error(`Не удалось загрузить сцену: HTTP ${response.status}`);
      scenePayload = await response.json() as unknown;
    }
    const loaded = normalizeObjects(readBoardPayload(scenePayload));
    const frameId = embedConfig.frameId === "solution" ? solutionDiagramFrameId(loaded) : embedConfig.frameId;
    objects = frameId ? selectFrameObjects(loaded, frameId) : loaded;
    if (frameId && !objects.some((object) => object.id === frameId && object.kind === "frame")) {
      throw new Error(`Фрейм «${embedConfig.frameId}» не найден в JSON-сцене`);
    }
    objects = new PhysicsScene(objects).validateForces();
    scene = new PhysicsScene(objects);
    selection.clear();
    if (!frameId) {
      const embeddedInk = readBoardInk(scenePayload);
      if (embeddedInk) inkStore.replaceAll(embeddedInk);
    }
    render();
    const frame = frameId ? scene.get(frameId) : undefined;
    if (frame?.kind === "frame") {
      renderer.fitBounds(scene.entity(frame).bounds(), 36);
    } else if (objects.length) {
      const bounds = objects.map((object) => scene.entity(object).bounds());
      renderer.fitBounds({
        left: Math.min(...bounds.map((bound) => bound.left)),
        top: Math.min(...bounds.map((bound) => bound.top)),
        right: Math.max(...bounds.map((bound) => bound.right)),
        bottom: Math.max(...bounds.map((bound) => bound.bottom)),
      }, 48);
    }
    updateZoom();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не удалось загрузить встроенную доску");
  }
}

function persistBoardSettings() {
  try { localStorage.setItem(BOARD_SETTINGS_KEY, JSON.stringify(boardSettings)); } catch {}
}

function updateJsonActions() {
  if (importBoardButton) importBoardButton.disabled = !boardSettings.allowJsonImport;
  if (exportBoardButton) exportBoardButton.disabled = !boardSettings.allowJsonExport;
}

function exportBoardJson() {
  if (!boardSettings.allowJsonExport) return;
  const blob = new Blob([serializeBoardDocument(createBoardDocument(objects, inkStore.all()))], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `physics-board-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  showToast("JSON-файл доски сохранён");
}

async function importBoardJson() {
  const file = importBoardFile?.files?.[0];
  if (!file || !boardSettings.allowJsonImport) return;
  try {
    if (file.size > 25_000_000) throw new Error("JSON-файл доски не должен превышать 25 МБ");
    const payload = JSON.parse(await file.text()) as unknown;
    const imported = new PhysicsScene(normalizeObjects(readBoardPayload(payload))).validateForces();
    // Файл без рукописи тоже заменяет доску целиком: старая запись не должна остаться поверх новой сцены.
    const importedInk = readBoardInk(payload) ?? [];
    if (!window.confirm("Заменить текущую доску содержимым JSON-файла? Действие можно отменить.")) return;
    const replaceOp: InkOp = { type: "replace", strokes: importedInk };
    const inverse = inkStore.apply(replaceOp);
    if (inverse) inkHistory.record(replaceOp, inverse);
    pushHistory(inverse ? "both" : "scene");
    if (inverse) afterInkChange(replaceOp);
    stopSimulation(false);
    objects = imported;
    scene = new PhysicsScene(objects);
    selection.clear();
    saveAndSync();
    render();
    showToast("Доска импортирована из JSON");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не удалось импортировать JSON");
  } finally {
    if (importBoardFile) importBoardFile.value = "";
  }
}

function syncFormulaOverlay() {
  const editedVectorId = selection.handle === "end" && selection.moved && scene.get(selection.primaryId)?.kind === "vector" ? selection.primaryId : null;
  formulaOverlay.render(objects, selection.ids, renderer.cameraTransform, matterEngine?.computedForces() || [], matterEngine?.motionTelemetry() || [], editedVectorId);
}

function syncTaskSolutionOverlay() {
  taskSolutionOverlay.render(objects, selection.ids, renderer.cameraTransform);
}

function syncInkLayer() {
  inkLayer.setCamera(renderer.cameraTransform);
  inkLayer.setGroups(objects);
}

function syncTextEditor() {
  if (!textEditor.id) return;
  const object = objects.find((item) => item.id === textEditor.id);
  if (!object || object.kind !== "text") {
    textEditor.close();
    textEditChanged = false;
    return;
  }
  textEditor.sync(object, renderer.cameraTransform);
}

function beginTextEdit(id: string, caret: number | "end" | Point) {
  if (!requireEditable()) return;
  const object = objects.find((item) => item.id === id && item.kind === "text");
  if (!object) return;
  if (textEditor.id && textEditor.id !== id) finishTextEdit();
  const text = object.text || "";
  let index = text.length;
  if (caret === "end") index = text.length;
  else if (typeof caret === "number") index = caret;
  else {
    const box = textBox(object);
    index = textCaretIndex(text, object.w, caret.x - box.left - TEXT_PAD_X, caret.y - box.top - TEXT_PAD_Y);
  }
  textEditChanged = false;
  textEditor.open(object, index, renderer.cameraTransform);
  render();
}

function applyTextTyping(value: string) {
  const id = textEditor.id;
  if (!id || !requireEditable()) return;
  const object = objects.find((item) => item.id === id && item.kind === "text");
  if (!object) return;
  const next = value.slice(0, BOARD_TEXT_LIMIT);
  if (next === (object.text || "")) return;
  if (!textEditChanged) {
    pushHistory();
    textEditChanged = true;
  }
  object.text = next;
  const fitted = fitBoardText(next, object.textFixedWidth ? object.w : undefined);
  if (!object.textFixedWidth) object.w = fitted.w;
  object.h = fitted.h;
  scene = new PhysicsScene(objects);
  saveAndSync();
  render();
}

function finishTextEdit() {
  if (!textEditor.id) return;
  textEditor.close();
  textEditChanged = false;
  render();
}

function startTextHandleDrag(handle: ResizeHandle, event: PointerEvent) {
  if (!requireEditable()) return;
  const id = textEditor.id;
  if (!id) return;
  finishTextEdit();
  const point = toBoardPoint(event);
  selection.selectHit(id, false);
  selection.beginDrag(id, handle, objects, simulationSceneLocked() || !hasCapability("edit"));
  pointerStart = point;
  canvas.setPointerCapture(event.pointerId);
  render();
}

function syncInkPanel() {
  inkPanel.update(inkTools.selectedIds, inkTools.selectionBounds(), renderer.cameraTransform);
}

/** Применяет операцию к чернилам: история, сохранение, рассылка. Возвращает false, если ничего не изменилось. */
function commitInk(op: InkOp) {
  if (!requireEditable()) return false;
  const inverse = inkStore.apply(op);
  if (!inverse) {
    if (op.type === "add" && inkStore.size >= INK_LIMITS.strokes) showToast("На доске слишком много рукописи. Сотрите лишнее");
    return false;
  }
  inkHistory.record(op, inverse);
  undoLog.push("ink");
  afterInkChange(op);
  return true;
}

function afterInkChange(op: InkOp | null) {
  inkTools.pruneSelection();
  if (workspace?.liveRequested) { workspace.queue(createBoardDocument(objects, inkStore.all())); return; }
  scheduleInkSave();
  if (op) sendInkOp(op);
}

function scheduleInkSave() {
  if (embedConfig.embedded) return;
  inkDirty = true;
  window.clearTimeout(inkSaveTimer);
  inkSaveTimer = window.setTimeout(saveInkNow, 500);
}

function saveInkNow() {
  window.clearTimeout(inkSaveTimer);
  if (embedConfig.embedded) return;
  if (bankEdit) {
    if (inkDirty) { inkDirty = false; saveBankEditDraft(bankEdit.item.id, createBoardDocument(objects, inkStore.all()), bankEdit.item.revision); }
    return;
  }
  if (workspace) {
    if (inkDirty && workspace.editable()) { inkDirty = false; workspace.queue(createBoardDocument(objects, inkStore.all())); }
    return;
  }
  try { localStorage.setItem(inkStorageKey, serializeInk(inkStore.all())); } catch {
    showToast("Не удалось сохранить рукопись: в браузере не хватает места");
  }
}

window.addEventListener("pagehide", saveInkNow);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveInkNow(); });

/** Большие операции делим на части: у сообщений WebRTC ограничен размер. */
function sendInkOp(op: InkOp) {
  if (op.type === "add") {
    for (const strokes of chunkStrokes(op.strokes)) collaboration.sendMessage({ type: "ink-op", op: { type: "add", strokes } });
    return;
  }
  if (op.type === "replace") {
    sendInkState();
    return;
  }
  for (let index = 0; index < op.ids.length; index += 1500) {
    collaboration.sendMessage({ type: "ink-op", op: { ...op, ids: op.ids.slice(index, index + 1500) } });
  }
}

function sendInkState() {
  const chunks = chunkStrokes(inkStore.all());
  chunks.forEach((strokes, part) => collaboration.sendMessage({ type: "ink-state", part, total: chunks.length, strokes }));
}

function handleInkMessage(message: Record<string, unknown>) {
  if (message.type === "ink-op") {
    const op = normalizeInkOp(message.op);
    if (!op || !inkStore.apply(op)) return;
  } else {
    const strokes = inkAssembler.accept(message);
    if (!strokes) return;
    inkStore.replaceAll(strokes);
  }
  inkTools.pruneSelection();
  scheduleInkSave();
}

/** Выделенную лассо рукопись превращает в слой-объект и прикрепляет к тому, что под ним. */
function groupInk(ids: string[]) {
  if (!requireEditable()) return;
  const strokes = ids.flatMap((id) => inkStore.get(id) ?? []);
  const bounds = inkStore.boundsOfIds(ids);
  if (!strokes.length || !bounds) return;
  if (strokes.length > INK_GROUP_LIMIT) {
    showToast(`В слой помещается не больше ${INK_GROUP_LIMIT} штрихов — выделите меньше`);
    return;
  }
  const target = findAttachTarget(scene, { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 });
  const removeOp: InkOp = { type: "remove", ids: strokes.map((stroke) => stroke.id) };
  const inverse = inkStore.apply(removeOp);
  if (!inverse) return;
  inkHistory.record(removeOp, inverse);
  pushHistory("both");
  const layer = createInkGroup(strokes, bounds, createId(), target?.id);
  objects.push(layer);
  scene = new PhysicsScene(objects);
  selection.replace([layer.id], layer.id);
  setTool("select");
  saveAndSync();
  afterInkChange(removeOp);
  render();
  showToast(target ? `Слой создан и прикреплён к ${attachTargetName(target)}` : "Слой создан. Перетащите его на схему или шаблон, чтобы прикрепить");
}

/** Возвращает слой в обычную рукопись на доске. */
function ungroupInk(id: string | null) {
  const layer = scene.get(id);
  if (layer?.kind !== "ink-group" || !requireEditable()) return;
  const addOp: InkOp = { type: "add", strokes: inkGroupStrokesInWorld(layer) };
  const inverse = inkStore.apply(addOp);
  if (!inverse) {
    showToast("Не удалось вернуть рукопись: на доске слишком много штрихов");
    return;
  }
  inkHistory.record(addOp, inverse);
  pushHistory("both");
  objects = scene.remove(new Set([layer.id]));
  scene = new PhysicsScene(objects);
  selection.clear();
  saveAndSync();
  afterInkChange(addOp);
  render();
  showToast("Слой возвращён в рукопись");
}

/** После перетаскивания слой заново ищет, к чему прикреплён: по центру под ним. */
function reattachInkGroup(layer: BoardObject) {
  const bounds = scene.entity(layer).bounds();
  const target = findAttachTarget(scene, { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 }, layer.id);
  if (target?.id === layer.parentId) return;
  layer.parentId = target?.id;
  showToast(target ? `Слой прикреплён к ${attachTargetName(target)}` : "Слой откреплён");
}

function renderInkSmoothingSetting() {
  if (!inkSmoothingInput || !inkSmoothingOutput) return;
  const level = Number(inkSmoothingInput.value);
  inkSmoothingOutput.value = ["Выключено", "Лёгкое", "Малое", "Среднее", "Сильное", "Максимальное"][level] || String(level);
  inkSmoothingOutput.textContent = `${level} · ${inkSmoothingOutput.value}`;
}

function openSolutionConfig(id: string | null) {
  if (!id || !solutionConfigDialog || !hasCapability("edit") || !requireEditable()) return;
  const object = scene.get(id);
  if (object?.kind !== "solution-template") return;
  const data = normalizeTaskSolutionData(object.solution);
  solutionEditingId = id;
  if (solutionModeInput) solutionModeInput.value = data.mode;
  if (solutionExpectedGivenInput) solutionExpectedGivenInput.value = data.expected.given.map((item) => [item.symbol, item.value || "", item.unit || "", item.siValue ?? "", item.siUnit || ""].join(" | ")).join("\n");
  if (solutionExpectedFindInput) solutionExpectedFindInput.value = data.expected.find.join(", ");
  if (solutionHintsSourceInput) solutionHintsSourceInput.value = data.hints.join("\n");
  if (solutionBlocksSourceInput) solutionBlocksSourceInput.value = data.blocks.map((block) => `${block.id} | ${block.kind} | ${block.content}`).join("\n");
  if (solutionBlockOrderInput) solutionBlockOrderInput.value = data.expected.solutionBlockIds.join(", ");
  if (solutionExpectedAnswerInput) solutionExpectedAnswerInput.value = data.expected.answer.value;
  if (solutionExpectedAnswerUnitInput) solutionExpectedAnswerUnitInput.value = data.expected.answer.unit;
  solutionConfigDialog.showModal();
}

function saveSolutionConfig() {
  if (!solutionEditingId) return;
  const id = solutionEditingId;
  const expectedGiven = (solutionExpectedGivenInput?.value || "").split(/\n/).flatMap((line) => {
    const [symbol = "", value = "", unit = "", rawSiValue = "", siUnit = ""] = line.split("|").map((item) => item.trim());
    if (!symbol) return [];
    const siValue = rawSiValue ? Number(rawSiValue.replace(",", ".")) : undefined;
    return [{ symbol, value: value || undefined, unit: unit || undefined, siValue: Number.isFinite(siValue) ? siValue : undefined, siUnit: siUnit || undefined }];
  });
  const blocks: SolutionBlock[] = (solutionBlocksSourceInput?.value || "").split(/\n/).flatMap((line, index) => {
    const [rawId = "", rawKind = "", ...contentParts] = line.split("|");
    const content = contentParts.join("|").trim();
    if (!content) return [];
    return [{ id: rawId.trim() || `block-${index + 1}`, kind: rawKind.trim() === "formula" ? "formula" as const : "text" as const, content }];
  });
  commit(() => {
    const object = scene.get(id);
    if (object?.kind !== "solution-template") return;
    const previous = normalizeTaskSolutionData(object.solution);
    const expectedFind = (solutionExpectedFindInput?.value || "").split(",").map((item) => item.trim()).filter(Boolean);
    const expectedSymbols = expectedGiven.map((item) => item.symbol);
    const next = normalizeTaskSolutionData({
      ...previous,
      mode: solutionModeInput?.value === "guided" ? "guided" : "sandbox",
      hints: (solutionHintsSourceInput?.value || "").split(/\n/).map((item) => item.trim()).filter(Boolean),
      blocks,
      assembledBlockIds: [],
      givenRows: expectedSymbols.length ? expectedSymbols.map((symbol) => {
        const existing = previous.givenRows.find((row) => normalizedSymbol(row.symbol) === normalizedSymbol(symbol));
        return existing || { id: createId(), symbol, value: "", unit: "" };
      }) : previous.givenRows,
      findRows: expectedFind.length ? expectedFind.map((symbol) => {
        const existing = previous.findRows.find((row) => normalizedSymbol(row.symbol) === normalizedSymbol(symbol));
        return existing || { id: createId(), symbol };
      }) : previous.findRows,
      expected: {
        given: expectedGiven,
        find: expectedFind,
        solutionBlockIds: (solutionBlockOrderInput?.value || "").split(",").map((item) => item.trim()).filter(Boolean),
        answer: { value: solutionExpectedAnswerInput?.value.trim() || "", unit: solutionExpectedAnswerUnitInput?.value.trim() || "" },
      },
    });
    object.solution = next;
  });
  solutionConfigDialog?.close();
  showToast(solutionModeInput?.value === "guided" ? "Режим проверки настроен" : "Включён режим песочницы");
}

function openSolutionHints(id: string) {
  const object = scene.get(id);
  if (object?.kind !== "solution-template" || !solutionHintsDialog || !solutionHintsList) return;
  const hints = normalizeTaskSolutionData(object.solution).hints;
  solutionHintsList.replaceChildren(...(hints.length ? hints : ["Подсказки для этой задачи ещё не подготовлены."]).map((hint) => {
    const item = document.createElement("li");
    item.textContent = hint;
    return item;
  }));
  solutionHintsDialog.showModal();
}

async function checkTaskSolution(id: string) {
  const object = scene.get(id);
  if (object?.kind !== "solution-template") return;
  const data = normalizeTaskSolutionData(object.solution);
  const result = validateTaskSolution(data);
  render();
  if (!result.configured) {
    showToast("Преподаватель ещё не настроил правильный ответ");
    return;
  }
  if (!result.complete) {
    showToast(taskSolutionCheckMessage(data, result), 3600);
    return;
  }
  if (!workspace?.homework || !workspace.api) {
    showToast("Решение заполнено верно");
    return;
  }
  try {
    await workspace.flush();
    const checked = await workspace.api.checkHomeworkBoard(workspace.homework.assignmentId, workspace.homework.itemId);
    showToast(checked.complete ? "Задача принята" : taskSolutionCheckMessage(data, result), 3600);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не удалось принять задачу", 3600);
  }
}

function normalizedSymbol(value: string) {
  return value.toLowerCase().replace(/[\s_{}\\]/g, "");
}

function openFormulaEditor(id: string | null) {
  if (!id || !formulaDialog || !formulaSourceInput || !formulaPreview) return;
  if (embedConfig.embedded && !hasCapability("edit")) return;
  if (!requireEditable()) return;
  const formula = objects.find((object) => object.id === id && object.kind === "formula");
  if (!formula) return;
  formulaEditingId = id;
  formulaSourceInput.value = normalizeFormulaSource(formula.text);
  renderFormula(formulaPreview, formulaSourceInput.value, true);
  formulaDialog.showModal();
  window.setTimeout(() => formulaSourceInput.focus(), 0);
}

function insertFormulaSnippet(input: HTMLTextAreaElement, snippet: string, placeholder: string) {
  const start = input.selectionStart ?? input.value.length;
  const result = applySnippet(input.value, start, input.selectionEnd ?? start, snippet, placeholder, MAX_FORMULA_SOURCE_LENGTH);
  input.value = result.value;
  input.focus();
  input.setSelectionRange(result.selectionStart, result.selectionEnd);
}

function saveAndSync() {
  if (bankEdit) {
    if (bankPreviewing) return;
    const document = createBoardDocument(objects, inkStore.all());
    bankWorkingDoc = document;
    saveBankEditDraft(bankEdit.item.id, document, bankEdit.item.revision);
    const template = objects.find((object) => object.kind === "solution-template");
    window.dispatchEvent(new CustomEvent("physics:bank-edit-dirty"));
    if (!bankSolutionEcho) window.dispatchEvent(new CustomEvent("physics:bank-edit-solution", { detail: template?.solution }));
    return;
  }
  if (workspace) { if (workspace.editable()) workspace.queue(createBoardDocument(objects, inkStore.all())); return; }
  if (!embedConfig.embedded) {
    try { localStorage.setItem(sceneStorageKey, JSON.stringify(createBoardDocument(objects))); } catch {}
  }
  sendBoardState();
}

function loadBoardSettings() {
  try {
    const saved = localStorage.getItem(BOARD_SETTINGS_KEY);
    return normalizeBoardSettings(saved ? JSON.parse(saved) : null);
  } catch {
    return normalizeBoardSettings(null);
  }
}

function renderPhysicsEpsilonSetting() {
  if (!physicsEpsilonInput || !physicsEpsilonOutput) return;
  const epsilon = physicsEpsilonForLevel(Number(physicsEpsilonInput.value));
  physicsEpsilonOutput.value = formatPhysicsEpsilon(epsilon);
  physicsEpsilonOutput.textContent = physicsEpsilonOutput.value;
}

function formatPhysicsEpsilon(epsilon: number) {
  if (epsilon === 1) return "Большая · 1";
  if (epsilon === 1e-3) return "Нормальная · 10⁻³";
  return "Малая · 10⁻⁶";
}

function formatSimulationSpeed(speed: number) {
  return `${String(speed).replace(".", ",")}×`;
}

function loadBoard() {
  try {
    const saved = localStorage.getItem(sceneStorageKey);
    if (saved) {
      const normalized = normalizeObjects(readBoardPayload(JSON.parse(saved) as unknown));
      const loaded = new PhysicsScene(upgradeGuidedFrictionDemo(normalized, createId)).validateForces();
      if (loaded.length || localStorage.getItem(GUIDED_FRICTION_DEMO_KEY)) return loaded;
    }
  } catch {}
  try { localStorage.setItem(GUIDED_FRICTION_DEMO_KEY, "1"); } catch {}
  return demoObjects();
}

function demoObjects(): BoardObject[] {
  return createGuidedFrictionDemo(createId);
}

function normalizeObjects(value: unknown): BoardObject[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<ObjectKind>(["frame", "task-card", "solution-template", "block", "ball", "pulley", "vector", "rope", "path", "formula", "text", "surface", "spring", "axes", "dipole", "atom", "orbit", "container", "ink-group"]);
  return value.slice(0, 500).flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const source = raw as Record<string, unknown>;
    if (!kinds.has(source.kind as ObjectKind)) return [];
    const object: BoardObject = {
      id: typeof source.id === "string" ? source.id.slice(0, 64) : createId(),
      kind: source.kind as ObjectKind,
      color: safeColor(typeof source.color === "string" ? source.color : "#ffffff"),
      label: typeof source.label === "string" ? source.label.slice(0, source.kind === "task-card" ? 160 : 24) : undefined,
      text: source.kind === "formula" ? normalizeFormulaSource(source.text) : typeof source.text === "string" ? source.text.slice(0, source.kind === "task-card" ? 1200 : source.kind === "text" ? BOARD_TEXT_LIMIT : 80) : undefined,
      x: numberOrUndefined(source.x), y: numberOrUndefined(source.y), w: numberOrUndefined(source.w), h: numberOrUndefined(source.h), r: numberOrUndefined(source.r), scale: numberOrUndefined(source.scale),
      x1: numberOrUndefined(source.x1), y1: numberOrUndefined(source.y1), x2: numberOrUndefined(source.x2), y2: numberOrUndefined(source.y2),
      parentId: typeof source.parentId === "string" ? source.parentId.slice(0, 64) : undefined,
      force: numberOrUndefined(source.force), mass: numberOrUndefined(source.mass), friction: numberOrUndefined(source.friction), staticFriction: numberOrUndefined(source.staticFriction), restitution: numberOrUndefined(source.restitution), airResistance: numberOrUndefined(source.airResistance), angle: numberOrUndefined(source.angle), stiffness: numberOrUndefined(source.stiffness), restLength: numberOrUndefined(source.restLength), temperature: numberOrUndefined(source.temperature), protons: numberOrUndefined(source.protons), neutrons: numberOrUndefined(source.neutrons), electrons: numberOrUndefined(source.electrons),
      forceRole: source.kind === "vector" && source.forceRole === "gravity" ? "gravity" : source.kind === "vector" ? forceRoleForLabel(typeof source.label === "string" ? source.label : undefined) : undefined,
      sourceId: typeof source.sourceId === "string" ? source.sourceId.slice(0, 64) : undefined,
      targetId: typeof source.targetId === "string" ? source.targetId.slice(0, 64) : undefined,
      sourceAnchor: isBodyAnchor(source.sourceAnchor) ? source.sourceAnchor : undefined,
      targetAnchor: isBodyAnchor(source.targetAnchor) ? source.targetAnchor : undefined,
      sourceFrameAnchor: isFrameAnchor(source.sourceFrameAnchor) ? source.sourceFrameAnchor : undefined,
      targetFrameAnchor: isFrameAnchor(source.targetFrameAnchor) ? source.targetFrameAnchor : undefined,
      pulleyId: typeof source.pulleyId === "string" ? source.pulleyId.slice(0, 64) : undefined,
      movable: source.movable === true,
      gravityEnabled: source.kind === "frame" && source.gravityEnabled === true,
      textFixedWidth: source.kind === "text" && source.textFixedWidth === true ? true : undefined,
      solution: source.kind === "solution-template" ? normalizeTaskSolutionData(source.solution) : undefined,
      strokes: source.kind === "ink-group" ? normalizeInkStrokes(source.strokes, INK_GROUP_LIMIT) : undefined,
      solutionLayout: source.kind === "solution-template" ? normalizeTaskSolutionLayout(source.solutionLayout, typeof source.w === "number" ? source.w : 1080, typeof source.h === "number" ? source.h : 680) : undefined,
    };
    if (source.velocity && typeof source.velocity === "object") {
      const velocity = source.velocity as Record<string, unknown>;
      if (typeof velocity.x === "number" && typeof velocity.y === "number") object.velocity = { x: finite(velocity.x), y: finite(velocity.y) };
    }
    if (Array.isArray(source.points)) {
      object.points = source.points.slice(0, 4000).flatMap((point) => {
        if (!point || typeof point !== "object") return [];
        const next = point as Record<string, unknown>;
        return typeof next.x === "number" && typeof next.y === "number" ? [{ x: finite(next.x), y: finite(next.y) }] : [];
      });
    }
    return [ensureTextSize(object)];
  });
}

function isBodyAnchor(value: unknown): value is BodyAnchor {
  return typeof value === "string" && ["left", "right", "top", "bottom", "top-left", "top-right", "bottom-left", "bottom-right"].includes(value);
}

function isFrameAnchor(value: unknown): value is FrameAnchor {
  return typeof value === "string" && ["top-left", "top", "top-right", "left-top", "left", "left-bottom", "right-top", "right", "right-bottom", "bottom-left", "bottom", "bottom-right"].includes(value);
}

async function shareLiveRoom() {
  dialog?.showModal();
  if (!hasCapability("collaboration")) return;
  if (!signalUrl) {
    if (shareResult) shareResult.hidden = true;
    setDialogStatus("Совместная доска сейчас недоступна.", true);
    return;
  }
  if (!roomId) roomId = createRoomId();
  exposeShareLink(roomId);
  if (!collaboration.active()) connectToRoom(roomId, true);
  await copyShareLink();
}

function connectToRoom(room: string, creating = false) {
  if (!hasCapability("collaboration")) return;
  if (!signalUrl) {
    setDialogStatus("Совместная доска сейчас недоступна.", true);
    dialog?.showModal();
    return;
  }
  if (!collaboration.connect(room, signalUrl, creating)) dialog?.showModal();
}

function sendBoardState() {
  collaboration.sendState();
}

function sendCursor(point: Point, drawing = false, strokeStart = false) {
  lastLocalCursor = point;
  if (groupLive) { groupLive.sendEphemeral({ k: "cur", x: point.x, y: point.y, d: drawing ? 1 : 0, s: strokeStart ? 1 : 0 }, strokeStart); return; }
  if (savedLive) { savedLive.sendCursor(point, drawing, strokeStart); return; }
  collaboration.sendCursor(point, drawing, strokeStart);
}

function exposeShareLink(room: string) {
  const href = buildLiveRoomUrl(window.location.href, room);
  if (shareInput) shareInput.value = href;
  if (shareResult) shareResult.hidden = false;
  window.history.replaceState({}, "", href);
}

async function copyShareLink() {
  if (!shareInput?.value) return;
  try {
    await navigator.clipboard.writeText(shareInput.value);
  } catch {
    shareInput.select();
    showToast("Ссылка выделена — скопируйте её вручную");
    return;
  }
  showToast("Ссылка скопирована");
}

function setConnectionStatus(state: "offline" | "waiting" | "online" | "error", text: string) {
  if (!statusPill) return;
  presence.setSessionActive(state === "waiting" || state === "online");
  statusPill.dataset.state = state;
  statusPill.setAttribute("role", "status");
  statusPill.innerHTML = state === "waiting" ? `<span class="loading loading-dots loading-xs" aria-hidden="true"></span>${escapeHtml(text)}` : `<span></span>${escapeHtml(text)}`;
}

function setDialogStatus(text: string, isError = false) {
  if (!dialogStatus) return;
  dialogStatus.textContent = text;
  dialogStatus.style.color = isError ? "var(--orange-text)" : "";
}

function showToast(message: string, duration = 2200) {
  if (!toast) return;
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), duration);
}

function createId() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function createRoomId() {
  return (crypto.randomUUID?.() || Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 10);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] || character);
}

function safeColor(value: string) {
  return COLORS.has(value.toLowerCase()) ? value.toLowerCase() : "#ffffff";
}

function finite(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? clamp(value, -5000, 5000) : fallback;
}

function numberOrUndefined(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? finite(value) : undefined;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
}

void startBoard().catch((error: unknown) => {
  const loading = document.querySelector<HTMLElement>("[data-board-loading]");
  if (loading) {
    loading.hidden = false;
    loading.querySelector("[data-board-loading-message]")!.textContent = error instanceof Error ? error.message : "Не удалось открыть доску";
  }
  window.dispatchEvent(new Event("physics:board-error"));
});
