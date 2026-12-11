import { useEffect, useMemo, useRef, useState } from "react";
import { renderLatexToString } from "../../lib/latex.ts";
import { normalizeTaskSolutionData, validateTaskSolution, type TaskSolutionData } from "../../scripts/physics/task-solution-model.ts";
import { dataFromDraft, draftFromData, draftSignature, nextId, type BlockDraft, type SolutionDraft, type StepDraft } from "./solutionDraft.ts";
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from "./icons.tsx";
import { Field, ListField } from "./ui.tsx";

export type SolutionTab = "steps" | "blocks" | "given" | "check";

const TABS: Array<{ id: SolutionTab; label: string }> = [
  { id: "steps", label: "Решение" },
  { id: "blocks", label: "Блоки" },
  { id: "given", label: "Дано и ответ" },
  { id: "check", label: "Проверка" },
];

function Latex({ source }: { source: string }) {
  const html = useMemo(() => {
    try { return renderLatexToString(source, { throwOnError: false, displayMode: false }); }
    catch { return ""; }
  }, [source]);
  return <span className="text-base" dangerouslySetInnerHTML={{ __html: html }} />;
}

const blockLabel = (block: BlockDraft) => (block.content.trim().length > 42 ? `${block.content.trim().slice(0, 40)}…` : block.content.trim());

/**
 * Редактор шаблона решения. Правки сразу уходят на доску (`onChange`), а в самом редакторе
 * хранится «мягкий» черновик: можно набирать пробелы, добавлять пустые этапы и блоки.
 */
export function SolutionTemplateEditor({
  value,
  onChange,
  tab,
  onTab,
}: {
  value: TaskSolutionData;
  onChange: (next: TaskSolutionData) => void;
  tab?: SolutionTab;
  onTab?: (tab: SolutionTab) => void;
}) {
  const [innerTab, setInnerTab] = useState<SolutionTab>("steps");
  const activeTab = tab ?? innerTab;
  const setTab = onTab ?? setInnerTab;
  const data = useMemo(() => normalizeTaskSolutionData(value), [value]);
  const [draft, setDraft] = useState<SolutionDraft>(() => draftFromData(value));
  const lastSignature = useRef(draftSignature(value));
  const latest = useRef(data);
  latest.current = data;
  const [walk, setWalk] = useState("");

  // Шаблон изменили не мы (доска, откат версии, предпросмотр) — подтягиваем в поля.
  useEffect(() => {
    const incoming = draftSignature(value);
    if (incoming === lastSignature.current) return;
    lastSignature.current = incoming;
    setDraft(draftFromData(value));
  }, [value]);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const edit = (patch: Partial<SolutionDraft> | ((current: SolutionDraft) => SolutionDraft)) => {
    const current = draftRef.current;
    const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
    if (next === current) return;
    draftRef.current = next;
    setDraft(next);
    const out = dataFromDraft(next, latest.current);
    lastSignature.current = draftSignature(out);
    onChange(out);
  };

  const validation = useMemo(() => validateTaskSolution(data), [data]);
  const blockIds = new Set(draft.blocks.map((block) => block.id));
  const usedBlocks = new Map<string, number>();
  draft.steps.forEach((step, index) => { if (step.blockId && blockIds.has(step.blockId) && !usedBlocks.has(step.blockId)) usedBlocks.set(step.blockId, index + 1); });
  const readyBlocks = draft.blocks.filter((block) => block.content.trim());

  const moveStep = (index: number, dir: -1 | 1) => edit((current) => {
    const other = index + dir;
    if (other < 0 || other >= current.steps.length) return current;
    const steps = [...current.steps];
    [steps[index], steps[other]] = [steps[other]!, steps[index]!];
    return { ...current, steps };
  });
  const patchStep = (index: number, patch: Partial<StepDraft>) => edit((current) => ({ ...current, steps: current.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)) }));
  const patchBlock = (index: number, patch: Partial<BlockDraft>) => edit((current) => ({ ...current, blocks: current.blocks.map((block, i) => (i === index ? { ...block, ...patch } : block)) }));
  const removeBlock = (index: number) => edit((current) => {
    const gone = current.blocks[index]?.id;
    return { ...current, blocks: current.blocks.filter((_, i) => i !== index), steps: current.steps.map((step) => (step.blockId === gone ? { ...step, blockId: "" } : step)) };
  });
  const addBlock = (kind: BlockDraft["kind"]) => edit((current) => ({ ...current, blocks: [...current.blocks, { id: nextId("b", current.blocks.map((block) => block.id)), kind, content: "" }] }));

  const runWalkthrough = (kind: "correct" | "partial" | "wrong") => {
    const current = latest.current;
    if (kind === "correct") {
      onChange({
        ...current,
        givenRows: current.expected.given.map((item, index) => ({ id: current.givenRows[index]?.id ?? `g${index}`, symbol: item.symbol, value: item.value ?? "", unit: item.unit ?? "" })),
        findRows: current.expected.find.map((symbol, index) => ({ id: current.findRows[index]?.id ?? `f${index}`, symbol })),
        assembledBlockIds: current.expected.solutionBlockIds,
        answer: { ...current.expected.answer },
      });
      setWalk("Собрано эталонное решение: на доске должны стоять зелёные отметки.");
    } else if (kind === "partial") {
      onChange({ ...current, assembledBlockIds: current.expected.solutionBlockIds.slice(0, 1), answer: { value: "", unit: "" } });
      setWalk("Оставлено неполное решение.");
    } else {
      const decoy = current.blocks.find((block) => !current.expected.solutionBlockIds.includes(block.id));
      onChange({ ...current, assembledBlockIds: decoy ? [decoy.id] : [], answer: { value: "0", unit: current.expected.answer.unit } });
      setWalk(decoy ? "Подставлен лишний блок и неверный ответ." : "Лишних блоков нет — добавьте дистрактор во вкладке «Блоки».");
    }
  };
  const clearStudent = () => {
    onChange({ ...latest.current, assembledBlockIds: [], answer: { value: "", unit: "" }, givenRows: normalizeTaskSolutionData({ ...latest.current, givenRows: [] }).givenRows, findRows: normalizeTaskSolutionData({ ...latest.current, findRows: [] }).findRows });
    setWalk("Поля ученика очищены.");
  };

  return (
    <div className="grid gap-3 text-sm">
      <div role="tablist" className="tabs tabs-border">
        {TABS.map((item) => (
          <button key={item.id} role="tab" type="button" className={`tab ${activeTab === item.id ? "tab-active" : ""}`} aria-selected={activeTab === item.id} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {activeTab === "steps" && (
        <div className="grid gap-3">
          <p className="opacity-70">Текст этапов виден ученику. Всё, что он должен собрать сам (формулы, ключевые шаги), вынесите в пропуск — блоки создаются во вкладке «Блоки».</p>
          {draft.steps.length === 0 && <p className="rounded-box border border-dashed border-base-content/30 p-3 opacity-70">Этапов пока нет. Добавьте первый.</p>}
          {draft.steps.map((step, index) => (
            <div key={step.id} className="grid gap-2 rounded-box border border-base-content/20 p-3">
              <div className="flex items-center gap-2">
                <span className="badge badge-outline">Этап {index + 1}</span>
                <span className="grow" />
                <button type="button" className="btn btn-outline btn-square btn-xs" aria-label="Выше" disabled={index === 0} onClick={() => moveStep(index, -1)}><IconArrowUp className="size-4" /></button>
                <button type="button" className="btn btn-outline btn-square btn-xs" aria-label="Ниже" disabled={index === draft.steps.length - 1} onClick={() => moveStep(index, 1)}><IconArrowDown className="size-4" /></button>
                <button type="button" className="btn btn-outline btn-square btn-xs" aria-label="Удалить этап" onClick={() => edit((current) => ({ ...current, steps: current.steps.filter((_, i) => i !== index) }))}><IconX className="size-4" /></button>
              </div>
              <textarea className="textarea min-h-20 w-full" aria-label={`Текст этапа ${index + 1}`} placeholder="Например: Запишем закон сохранения импульса:" value={step.prompt} onChange={(event) => patchStep(index, { prompt: event.target.value })} />
              <label className="fieldset">
                <span className="fieldset-legend">Пропуск после текста</span>
                <select className="select select-sm w-full" value={step.blockId} onChange={(event) => patchStep(index, { blockId: event.target.value })}>
                  <option value="">Без пропуска</option>
                  {readyBlocks.map((block) => <option key={block.id} value={block.id}>{blockLabel(block)}</option>)}
                </select>
              </label>
            </div>
          ))}
          <button type="button" className="btn btn-outline btn-sm justify-self-start" onClick={() => edit((current) => ({ ...current, steps: [...current.steps, { id: nextId("step-", current.steps.map((step) => step.id)), prompt: "", blockId: "" }] }))}>
            <IconPlus className="size-4" /> Этап
          </button>
          <Field label="Подсказки" hint="По одной на строку: модель → оси → закон → проверка. Ученик получает их по очереди." className="mt-1">
            <textarea className="textarea min-h-24 w-full" value={draft.hints} onChange={(event) => edit({ hints: event.target.value })} />
          </Field>
        </div>
      )}

      {activeTab === "blocks" && (
        <div className="grid gap-3">
          <p className="opacity-70">Блоки — карточки, из которых ученик собирает решение. Блок без пропуска становится дистрактором: он нужен, чтобы можно было ошибиться.</p>
          {draft.blocks.length === 0 && <p className="rounded-box border border-dashed border-base-content/30 p-3 opacity-70">Блоков пока нет.</p>}
          {draft.blocks.map((block, index) => (
            <div key={block.id} className="grid gap-2 rounded-box border border-base-content/20 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="join" role="group" aria-label="Тип блока">
                  <button type="button" className={`btn btn-sm join-item ${block.kind === "text" ? "btn-secondary" : "btn-outline"}`} onClick={() => patchBlock(index, { kind: "text" })}>Текст</button>
                  <button type="button" className={`btn btn-sm join-item ${block.kind === "formula" ? "btn-secondary" : "btn-outline"}`} onClick={() => patchBlock(index, { kind: "formula" })}>Формула</button>
                </div>
                {usedBlocks.has(block.id)
                  ? <span className="badge badge-success badge-outline">в этапе {usedBlocks.get(block.id)}</span>
                  : <span className="badge badge-warning badge-outline">лишний</span>}
                <span className="grow" />
                <button type="button" className="btn btn-outline btn-square btn-xs" aria-label="Удалить блок" onClick={() => removeBlock(index)}><IconX className="size-4" /></button>
              </div>
              <input className={`input w-full ${block.kind === "formula" ? "font-mono" : ""}`} aria-label="Содержимое блока" placeholder={block.kind === "formula" ? "p_1 + p_2 = p'_1 + p'_2" : "Текст блока"} value={block.content} onChange={(event) => patchBlock(index, { content: event.target.value })} />
              {block.kind === "formula" && block.content.trim() && <div className="rounded-field bg-base-100 px-3 py-2"><Latex source={block.content} /></div>}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => addBlock("text")}><IconPlus className="size-4" /> Текст</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => addBlock("formula")}><IconPlus className="size-4" /> Формула</button>
          </div>
        </div>
      )}

      {activeTab === "given" && (
        <div className="grid gap-3">
          <Field as="div" label="Дано (эталон)" hint="Эти строки ученик должен записать сам. Значение и единицу можно не задавать, тогда проверяется только обозначение.">
            <div className="grid gap-2">
              {draft.given.map((row, index) => (
                <div key={row.key} className="grid grid-cols-[4.5rem_minmax(0,1fr)_5rem_auto] gap-2">
                  <input className="input input-sm" aria-label="Обозначение" placeholder="m" value={row.symbol} onChange={(event) => edit((current) => ({ ...current, given: current.given.map((item, i) => (i === index ? { ...item, symbol: event.target.value } : item)) }))} />
                  <input className="input input-sm" aria-label="Значение" placeholder="0,25" value={row.value} onChange={(event) => edit((current) => ({ ...current, given: current.given.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)) }))} />
                  <input className="input input-sm" aria-label="Единица" placeholder="кг" value={row.unit} onChange={(event) => edit((current) => ({ ...current, given: current.given.map((item, i) => (i === index ? { ...item, unit: event.target.value } : item)) }))} />
                  <button type="button" className="btn btn-outline btn-square btn-sm" aria-label="Удалить строку" onClick={() => edit((current) => ({ ...current, given: current.given.filter((_, i) => i !== index) }))}><IconX className="size-4" /></button>
                </div>
              ))}
              <button type="button" className="btn btn-outline btn-sm justify-self-start" onClick={() => edit((current) => ({ ...current, given: [...current.given, { key: nextId("g", current.given.map((row) => row.key)), symbol: "", value: "", unit: "" }] }))}>
                <IconPlus className="size-4" /> Величина
              </button>
            </div>
          </Field>
          <ListField label="Найти" hint="Обозначения через запятую." value={draft.find} onValue={(find) => edit({ find })} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Ответ"><input className="input w-full" value={draft.answer.value} onChange={(event) => edit({ answer: { ...draft.answer, value: event.target.value } })} /></Field>
            <Field label="Единица"><input className="input w-full" value={draft.answer.unit} onChange={(event) => edit({ answer: { ...draft.answer, unit: event.target.value } })} /></Field>
          </div>
        </div>
      )}

      {activeTab === "check" && (
        <div className="grid gap-3">
          <p className="opacity-70">Заполните поля шаблона на доске так, как это сделал бы ученик, и посмотрите, как сработает проверка.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => runWalkthrough("correct")}>Как ученик: верно</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => runWalkthrough("partial")}>Неполно</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => runWalkthrough("wrong")}>С дистрактором</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={clearStudent}>Очистить</button>
          </div>
          {walk && <p role="status" className="opacity-80">{walk}</p>}
          <div role="status" className={`alert alert-soft ${validation.configured ? (validation.complete ? "alert-success" : "alert-warning") : "alert-info"}`}>
            {validation.configured ? (validation.complete ? "Эталон собирается целиком." : "Эталон ещё не закрыт: на доске остались незаполненные или неверные поля.") : "Эталон не задан: добавьте «Дано», «Найти», пропуски или ответ."}
          </div>
        </div>
      )}
    </div>
  );
}
