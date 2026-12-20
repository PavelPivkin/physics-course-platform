import type { CameraTransform } from "./formula-overlay";
import { BOARD_TEXT_LIMIT, TEXT_FONT_SIZE, TEXT_PAD_X, TEXT_PAD_Y, createPhysicsEntity, textBox, type BoardObject, type ResizeHandle } from "./model";
import { TEXT_LINE_HEIGHT } from "./text-layout";

const HANDLE_CURSOR: Record<ResizeHandle, string> = {
  "resize-n": "ns-resize",
  "resize-s": "ns-resize",
  "resize-e": "ew-resize",
  "resize-w": "ew-resize",
  "resize-ne": "nesw-resize",
  "resize-sw": "nesw-resize",
  "resize-nw": "nwse-resize",
  "resize-se": "nwse-resize",
};

export class BoardTextEditor {
  private readonly world = document.createElement("div");
  private readonly field = document.createElement("textarea");
  private readonly handles = new Map<ResizeHandle, HTMLButtonElement>();
  private editingId: string | null = null;
  private ignoreBlur = false;

  constructor(
    root: HTMLElement,
    private readonly onInput: (value: string) => void,
    private readonly onFinish: () => void,
    private readonly onHandleDown: (handle: ResizeHandle, event: PointerEvent) => void,
  ) {
    this.world.className = "text-editor-overlay-world";
    this.field.className = "board-text-editor";
    this.field.maxLength = BOARD_TEXT_LIMIT;
    this.field.spellcheck = false;
    this.field.rows = 1;
    this.field.hidden = true;
    this.field.setAttribute("aria-label", "Текст на доске");
    this.field.style.font = `${TEXT_FONT_SIZE}px/${TEXT_LINE_HEIGHT} Rubik, sans-serif`;
    this.field.style.padding = `${TEXT_PAD_Y - 2}px ${TEXT_PAD_X - 2}px`;
    this.field.addEventListener("input", () => this.onInput(this.field.value));
    this.field.addEventListener("blur", (event) => {
      if (this.ignoreBlur) return;
      const next = event.relatedTarget;
      if (next instanceof HTMLElement && next.classList.contains("board-text-handle")) return;
      this.onFinish();
    });
    this.field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        this.field.blur();
      }
    });
    this.world.append(this.field);
    root.append(this.world);
  }

  get id() {
    return this.editingId;
  }

  open(object: BoardObject, caret: number, camera: CameraTransform) {
    this.editingId = object.id;
    this.field.hidden = false;
    this.field.value = object.text || "";
    this.place(object, camera);
    this.field.focus();
    const index = Math.max(0, Math.min(caret, this.field.value.length));
    this.field.setSelectionRange(index, index);
  }

  sync(object: BoardObject, camera: CameraTransform) {
    if (this.editingId !== object.id) return;
    this.place(object, camera);
  }

  close() {
    this.ignoreBlur = true;
    this.editingId = null;
    this.field.hidden = true;
    for (const handle of this.handles.values()) handle.hidden = true;
    this.field.blur();
    this.ignoreBlur = false;
  }

  private place(object: BoardObject, camera: CameraTransform) {
    const box = textBox(object);
    this.world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
    this.field.style.left = `${box.left}px`;
    this.field.style.top = `${box.top}px`;
    this.field.style.width = `${box.right - box.left}px`;
    this.field.style.height = `${box.bottom - box.top}px`;
    this.placeHandles(object);
  }

  private placeHandles(object: BoardObject) {
    const visible = new Set<ResizeHandle>();
    for (const item of createPhysicsEntity(object).resizeHandles()) {
      visible.add(item.handle);
      let handle = this.handles.get(item.handle);
      if (!handle) {
        handle = document.createElement("button");
        handle.type = "button";
        handle.className = "board-text-handle";
        handle.tabIndex = -1;
        handle.style.cursor = HANDLE_CURSOR[item.handle];
        handle.setAttribute("aria-label", "Изменить размер текста");
        handle.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.onHandleDown(item.handle, event);
        });
        this.handles.set(item.handle, handle);
        this.world.append(handle);
      }
      handle.hidden = false;
      handle.style.left = `${item.point.x}px`;
      handle.style.top = `${item.point.y}px`;
    }
    for (const [name, handle] of this.handles) {
      if (!visible.has(name)) handle.hidden = true;
    }
  }
}
