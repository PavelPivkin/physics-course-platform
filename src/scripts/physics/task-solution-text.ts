/**
 * Разметка текста этапа решения. Одна строка со знаками, без отдельного формата данных:
 *
 * - `$\frac{a}{b}$` — формула прямо в предложении (LaTeX);
 * - `[[id]]` — пропуск: сюда ученик перетащит блок с этим id;
 * - строка, где только `[[id]]`, — пропуск на всю ширину под текстом;
 * - `\$` — обычный знак доллара.
 */
export type PromptSegment =
  | { type: "text"; value: string }
  | { type: "math"; latex: string }
  | { type: "slot"; blockId: string };

export type PromptLine = {
  /** В строке только пропуск: рисуется отдельным широким полем. */
  block: boolean;
  segments: PromptSegment[];
};

const TOKEN = /\\\$|\$((?:\\.|[^$\\\n])+)\$|\[\[([A-Za-z0-9._-]+)\]\]/g;

export function parsePromptSegments(line: string): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let last = 0;
  const pushText = (value: string) => {
    if (!value) return;
    const previous = segments.at(-1);
    if (previous?.type === "text") previous.value += value;
    else segments.push({ type: "text", value });
  };
  for (const match of line.matchAll(TOKEN)) {
    pushText(line.slice(last, match.index));
    last = match.index + match[0].length;
    if (match[0] === "\\$") pushText("$");
    else if (match[1] !== undefined) segments.push({ type: "math", latex: match[1] });
    else segments.push({ type: "slot", blockId: match[2]! });
  }
  pushText(line.slice(last));
  return segments;
}

export function parsePrompt(prompt: string): PromptLine[] {
  return prompt.split("\n").map((line) => {
    const segments = parsePromptSegments(line);
    const meaningful = segments.filter((segment) => segment.type !== "text" || segment.value.trim());
    return { block: meaningful.length === 1 && meaningful[0]!.type === "slot", segments };
  });
}

/** id пропусков в порядке появления. Это порядок слотов, по которому собирается решение. */
export function promptSlotIds(prompt: string): string[] {
  return [...prompt.matchAll(TOKEN)].flatMap((match) => (match[2] ? [match[2]] : []));
}

/** Убирает пропуски на несуществующие блоки и повторные ссылки на уже использованный блок. */
export function sanitizePromptSlots(prompt: string, validIds: ReadonlySet<string>, seen: Set<string>): string {
  return prompt.replace(TOKEN, (token, _math, id: string | undefined) => {
    if (id === undefined) return token;
    if (!validIds.has(id) || seen.has(id)) return "";
    seen.add(id);
    return token;
  });
}

/** Простой текст без разметки: для подписей и поиска. */
export function promptPlainText(prompt: string): string {
  return parsePrompt(prompt).map((line) => line.segments.map((segment) => (segment.type === "text" ? segment.value : segment.type === "math" ? segment.latex : "")).join("")).join("\n");
}
