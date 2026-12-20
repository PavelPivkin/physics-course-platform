import type { CameraTransform } from "./formula-overlay";
import { BOARD_TEXT_LIMIT, TEXT_FONT_SIZE, TEXT_PAD_X, TEXT_PAD_Y, textBox, type BoardObject } from "./model";
import { TEXT_LINE_HEIGHT } from "./text-layout";

export class BoardTextEditor {
  private readonly world = document.createElement("div");
  private readonly field = document.createElement("textarea");
  private editingId: string | null = null;
  private ignoreBlur = false;

  constructor(
    root: HTMLElement,
    private readonly onInput: (value: string) => void,
    private readonly onFinish: () => void,
  ) {
    this.world.className = "text-editor-overlay-world";
    this.field.className = "board-text-editor";
    this.field.maxLength = BOARD_TEXT_LIMIT;
    this.field.spellcheck = false;
    this.field.hidden = true;
    this.field.setAttribute("aria-label", "Текст на доске");
    this.field.style.font = `${TEXT_FONT_SIZE}px/${TEXT_LINE_HEIGHT} Rubik, sans-serif`;
    this.field.style.padding = `${TEXT_PAD_Y}px ${TEXT_PAD_X}px`;
    this.field.addEventListener("input", () => this.onInput(this.field.value));
    this.field.addEventListener("blur", () => {
      if (this.ignoreBlur) return;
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
  }
}
