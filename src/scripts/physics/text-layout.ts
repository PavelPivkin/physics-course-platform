import {
  BOARD_TEXT_LIMIT,
  TEXT_FONT_SIZE,
  TEXT_MAX_HEIGHT,
  TEXT_MAX_WIDTH,
  TEXT_MIN_HEIGHT,
  TEXT_MIN_WIDTH,
  TEXT_PAD_X,
  TEXT_PAD_Y,
} from "./model.ts";

export const TEXT_LINE_HEIGHT = 1.25;
const CHAR_WIDTH = TEXT_FONT_SIZE * 0.62;

type LaidLine = { text: string; start: number; end: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const lineWidth = (text: string) => text.length * CHAR_WIDTH;

function wrapSource(source: string, contentWidth: number): LaidLine[] {
  const lines: LaidLine[] = [];
  let index = 0;
  while (index <= source.length) {
    if (index === source.length) {
      if (source.length === 0 || source.endsWith("\n")) lines.push({ text: "", start: index, end: index });
      break;
    }
    if (source[index] === "\n") {
      lines.push({ text: "", start: index, end: index });
      index += 1;
      continue;
    }
    let end = index;
    let lastSpace = -1;
    while (end < source.length && source[end] !== "\n") {
      const next = source.slice(index, end + 1);
      if (lineWidth(next) > contentWidth && end > index) break;
      if (source[end] === " ") lastSpace = end;
      end += 1;
    }
    if (end < source.length && source[end] !== "\n" && lastSpace > index) {
      lines.push({ text: source.slice(index, lastSpace), start: index, end: lastSpace });
      index = lastSpace + 1;
      continue;
    }
    lines.push({ text: source.slice(index, end), start: index, end });
    if (end < source.length && source[end] === "\n") {
      index = end + 1;
      if (index === source.length) lines.push({ text: "", start: index, end: index });
      continue;
    }
    index = end;
  }
  return lines.length ? lines : [{ text: "", start: 0, end: 0 }];
}

/** Раскладка текста: ширина обнимает строку, пока её не зафиксировали ручкой. */
export function layoutBoardText(text: string, fixedWidth?: number) {
  const source = (text || "").slice(0, BOARD_TEXT_LIMIT);
  const maxContent = TEXT_MAX_WIDTH - TEXT_PAD_X * 2;
  const minContent = Math.max(CHAR_WIDTH, TEXT_MIN_WIDTH - TEXT_PAD_X * 2);
  const locked = typeof fixedWidth === "number" && fixedWidth > 0;
  const wrapContent = locked
    ? clamp(fixedWidth - TEXT_PAD_X * 2, minContent, maxContent)
    : maxContent;
  const lines = wrapSource(source, wrapContent);
  const longest = lines.reduce((max, line) => Math.max(max, lineWidth(line.text)), 0);
  const content = locked ? wrapContent : clamp(longest, minContent, maxContent);
  const w = locked
    ? clamp(fixedWidth, TEXT_MIN_WIDTH, TEXT_MAX_WIDTH)
    : clamp(content + TEXT_PAD_X * 2, TEXT_MIN_WIDTH, TEXT_MAX_WIDTH);
  const h = clamp(lines.length * TEXT_FONT_SIZE * TEXT_LINE_HEIGHT + TEXT_PAD_Y * 2, TEXT_MIN_HEIGHT, TEXT_MAX_HEIGHT);
  return { w, h, lines };
}

export function fitBoardText(text: string, fixedWidth?: number) {
  const layout = layoutBoardText(text, fixedWidth);
  return { w: layout.w, h: layout.h };
}

export function textCaretIndex(text: string, wrapBoxWidth: number | undefined, localX: number, localY: number) {
  const layout = layoutBoardText(text, wrapBoxWidth);
  const lineHeight = TEXT_FONT_SIZE * TEXT_LINE_HEIGHT;
  const lineIndex = clamp(Math.floor(localY / lineHeight), 0, layout.lines.length - 1);
  const line = layout.lines[lineIndex];
  let offset = line.start;
  for (let i = 0; i < line.text.length; i += 1) {
    const before = lineWidth(line.text.slice(0, i));
    const after = lineWidth(line.text.slice(0, i + 1));
    if (localX < (before + after) / 2) return offset;
    offset = line.start + i + 1;
  }
  return line.end;
}
