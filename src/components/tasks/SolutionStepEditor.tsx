import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { parsePrompt } from "../../scripts/physics/task-solution-text.ts";
import type { BlockDraft } from "./solutionDraft.ts";
import { BlockContent, Latex } from "./ui.tsx";

export type StepApply = { prompt: string; newBlock?: BlockDraft };

const looksLikeFormula = (text: string) => /[=\\^_{}]|\d\s*[+\-*/]\s*\d/.test(text);
const preventBlur = (event: { preventDefault: () => void }) => event.preventDefault();

/** Как этап выглядит у ученика. Пропуск показан пунктирной плашкой с эталонным блоком внутри. */
function StepPreview({ prompt, blocks, takenBefore }: { prompt: string; blocks: BlockDraft[]; takenBefore: ReadonlySet<string> }) {
  const lines = parsePrompt(prompt);
  const seen = new Set(takenBefore);
  const chip = (blockId: string, wide: boolean, key: string | number) => {
    const block = blocks.find((item) => item.id === blockId);
    const problem = !block ? "нет такого блока" : !block.content.trim() ? "блок пустой" : seen.has(blockId) ? "блок уже стоит выше" : "";
    seen.add(blockId);
    return (
      <span
        key={key}
        title={problem || "Пропуск: ученик перетащит сюда блок. Показан эталон."}
        className={`${wide ? "flex w-full" : "inline-flex"} mx-0.5 min-h-7 items-center rounded-field border border-dashed px-2 py-0.5 align-middle ${problem ? "border-error text-error" : "border-secondary/70 bg-secondary/10"}`}
      >
        {problem ? problem : block && <span><BlockContent kind={block.kind} content={block.content} /></span>}
      </span>
    );
  };
  if (!prompt.trim()) return <p className="text-sm opacity-50">Здесь появится текст этапа.</p>;
  return (
    <div className="grid gap-1 text-sm leading-relaxed">
      {lines.map((line, index) => {
        if (line.block) {
          const slot = line.segments.find((segment) => segment.type === "slot");
          return <div key={index}>{slot?.type === "slot" ? chip(slot.blockId, true, index) : null}</div>;
        }
        if (!line.segments.length) return null;
        return (
          <p key={index}>
            {line.segments.map((segment, i) => (
              segment.type === "text" ? <span key={i} className="whitespace-pre-wrap">{segment.value}</span>
                : segment.type === "math" ? <Latex key={i} source={segment.latex} />
                : chip(segment.blockId, false, i)
            ))}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Текст этапа с вставками. Формулы и пропуски вставляются кнопками, а ниже сразу виден результат.
 * Разметка остаётся обычным текстом, поэтому её можно править и руками.
 */
export function SolutionStepEditor({
  index,
  prompt,
  blocks,
  takenBefore,
  freeBlocks,
  actions,
  onApply,
}: {
  index: number;
  prompt: string;
  blocks: BlockDraft[];
  /** Блоки, уже поставленные в пропуски предыдущих этапов. */
  takenBefore: ReadonlySet<string>;
  /** Блоки с текстом, которым ещё не назначен пропуск. */
  freeBlocks: BlockDraft[];
  actions: ReactNode;
  onApply: (change: StepApply) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const [selected, setSelected] = useState(false);

  const range = () => ({ start: area.current?.selectionStart ?? prompt.length, end: area.current?.selectionEnd ?? prompt.length });
  const trackSelection = () => setSelected(range().start !== range().end);
  const apply = (next: string, start: number, end = start, newBlock?: BlockDraft) => {
    caret.current = { start, end };
    onApply({ prompt: next, newBlock });
  };

  // Каретка после программной вставки: React вернёт значение в поле позже, чем мы знаем новую позицию.
  useLayoutEffect(() => {
    const target = caret.current;
    if (!target || !area.current) return;
    caret.current = null;
    area.current.focus();
    area.current.setSelectionRange(target.start, target.end);
    setSelected(target.start !== target.end);
  }, [prompt]);

  const insertMath = () => {
    const { start, end } = range();
    const chosen = prompt.slice(start, end);
    if (chosen) apply(`${prompt.slice(0, start)}$${chosen}$${prompt.slice(end)}`, start + 1, end + 1);
    else apply(`${prompt.slice(0, start)}$$${prompt.slice(end)}`, start + 1);
  };

  const insertToken = (id: string) => {
    const { start, end } = range();
    const token = `[[${id}]]`;
    const before = prompt.slice(0, start);
    const spaced = before && !/[\s(]$/.test(before) ? " " : "";
    apply(`${before}${spaced}${token}${prompt.slice(end)}`, before.length + spaced.length + token.length);
  };

  const makeBlock = (kind: BlockDraft["kind"]) => {
    const { start, end } = range();
    let from = start;
    let to = end;
    let content = prompt.slice(from, to).trim();
    if (!content) return;
    // Выделили то, что уже стоит внутри $…$: забираем знаки доллара вместе с выделением.
    if (prompt[from - 1] === "$" && prompt[to] === "$") { from -= 1; to += 1; }
    if (content.startsWith("$") && content.endsWith("$") && content.length > 2) content = content.slice(1, -1).trim();
    const id = nextBlockId(blocks);
    const token = `[[${id}]]`;
    apply(`${prompt.slice(0, from)}${token}${prompt.slice(to)}`, from + token.length, from + token.length, { id, kind, content });
  };

  const guessed = looksLikeFormula(prompt.slice(range().start, range().end)) ? "formula" : "text";

  return (
    <div className="grid gap-2 rounded-box border border-base-content/20 p-3">
      <div className="flex items-center gap-2">
        <span className="badge badge-outline">Этап {index + 1}</span>
        <span className="grow" />
        {actions}
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={`Вставки в этап ${index + 1}`}>
        <button type="button" className="btn btn-outline btn-xs" onMouseDown={preventBlur} onClick={insertMath} title="Формула прямо в тексте. Выделенное оборачивается в $…$">
          Формула
        </button>
        <button type="button" className="btn btn-outline btn-xs" disabled={!selected} onMouseDown={preventBlur} onClick={() => makeBlock(guessed)} title="Выделенный кусок станет блоком, а на его месте появится пропуск">
          Выделенное → пропуск
        </button>
        {selected && (
          <span className="join" role="group" aria-label="Тип нового блока">
            <button type="button" className={`btn btn-xs join-item ${guessed === "formula" ? "btn-secondary" : "btn-outline"}`} onMouseDown={preventBlur} onClick={() => makeBlock("formula")}>как формула</button>
            <button type="button" className={`btn btn-xs join-item ${guessed === "text" ? "btn-secondary" : "btn-outline"}`} onMouseDown={preventBlur} onClick={() => makeBlock("text")}>как текст</button>
          </span>
        )}
      </div>

      <textarea
        ref={area}
        className="textarea min-h-24 w-full [field-sizing:content]"
        aria-label={`Текст этапа ${index + 1}`}
        placeholder={"Запишем закон сохранения импульса:\n[[b1]]"}
        value={prompt}
        onChange={(event) => { onApply({ prompt: event.target.value }); trackSelection(); }}
        onSelect={trackSelection}
        onKeyUp={trackSelection}
        onMouseUp={trackSelection}
      />

      {freeBlocks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs opacity-70">Вставить блок:</span>
          {freeBlocks.map((block) => (
            <button key={block.id} type="button" className="btn btn-outline btn-xs h-auto min-h-7 max-w-full py-0.5 font-normal normal-case" onMouseDown={preventBlur} onClick={() => insertToken(block.id)}>
              <span className="truncate"><BlockContent kind={block.kind} content={block.content} /></span>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-field bg-base-100 px-3 py-2">
        <p className="mb-1 text-[0.7rem] uppercase tracking-wider opacity-50">У ученика</p>
        <StepPreview prompt={prompt} blocks={blocks} takenBefore={takenBefore} />
      </div>
    </div>
  );
}

export function nextBlockId(blocks: BlockDraft[]): string {
  const used = new Set(blocks.map((block) => block.id));
  let n = 1;
  while (used.has(`b${n}`)) n += 1;
  return `b${n}`;
}
