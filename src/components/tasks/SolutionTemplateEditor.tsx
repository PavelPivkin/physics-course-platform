import { useMemo, useState } from "react";
import {
  normalizeTaskSolutionData,
  validateTaskSolution,
  type ExpectedQuantity,
  type SolutionBlock,
  type TaskSolutionData,
} from "../../scripts/physics/task-solution-model.ts";
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from "./icons.tsx";
import { ListField } from "./ui.tsx";

export function SolutionTemplateEditor({
  value,
  onChange,
}: {
  value: TaskSolutionData;
  onChange: (next: TaskSolutionData) => void;
}) {
  const data = normalizeTaskSolutionData(value);
  const [walk, setWalk] = useState("");
  const [prose, setProse] = useState(false);
  const validation = useMemo(() => validateTaskSolution(data), [data]);
  const patch = (next: Partial<TaskSolutionData>) => onChange({ ...data, ...next });
  const proseText = data.solutionSteps.map((step) => step.expectedBlockId ? `${step.prompt} [[${step.expectedBlockId}]]` : step.prompt).join("\n\n");

  const runWalkthrough = (kind: "correct" | "partial" | "wrong") => {
    if (kind === "correct") {
      const assembled = data.expected.solutionBlockIds;
      onChange({
        ...data,
        givenRows: data.expected.given.map((item, index) => ({ id: data.givenRows[index]?.id ?? `g${index}`, symbol: item.symbol, value: item.value ?? "", unit: item.unit ?? "" })),
        findRows: data.expected.find.map((symbol, index) => ({ id: data.findRows[index]?.id ?? `f${index}`, symbol })),
        assembledBlockIds: assembled,
        answer: { ...data.expected.answer },
      });
      setWalk("Собрано эталонное решение. Проверьте зелёные отметки на доске.");
    } else if (kind === "partial") {
      onChange({ ...data, assembledBlockIds: data.expected.solutionBlockIds.slice(0, 1), answer: { value: "", unit: "" } });
      setWalk("Оставлено неполное решение.");
    } else {
      const decoy = data.blocks.find((block) => !data.expected.solutionBlockIds.includes(block.id));
      onChange({ ...data, assembledBlockIds: decoy ? [decoy.id] : [], answer: { value: "0", unit: data.expected.answer.unit } });
      setWalk("Подставлен дистрактор и неверный ответ.");
    }
  };

  return (
    <div className="grid gap-3 text-sm">
      <div className="join">
        <button className={`btn btn-xs join-item ${prose ? "" : "btn-active"}`} type="button" onClick={() => setProse(false)}>Этапы и блоки</button>
        <button className={`btn btn-xs join-item ${prose ? "btn-active" : ""}`} type="button" onClick={() => setProse(true)}>Связный текст с пропусками</button>
      </div>
      <div>
        <p className="fieldset-legend px-0 py-1">Дано (эталон)</p>
        {data.expected.given.map((row, index) => (
          <div key={`${row.symbol}-${index}`} className="join w-full mb-1">
            <input className="input input-sm join-item w-20" placeholder="m" value={row.symbol} onChange={(event) => patchGiven(index, { ...row, symbol: event.target.value })} />
            <input className="input input-sm join-item w-24" placeholder="10" value={row.value ?? ""} onChange={(event) => patchGiven(index, { ...row, value: event.target.value })} />
            <input className="input input-sm join-item w-20" placeholder="кг" value={row.unit ?? ""} onChange={(event) => patchGiven(index, { ...row, unit: event.target.value })} />
            <button className="btn btn-sm join-item" type="button" onClick={() => patch({ expected: { ...data.expected, given: data.expected.given.filter((_, i) => i !== index) } })}><IconX className="size-3" /></button>
          </div>
        ))}
        <button className="btn btn-outline btn-xs" type="button" onClick={() => patch({ expected: { ...data.expected, given: [...data.expected.given, { symbol: "" }] } })}><IconPlus className="size-3" /> Величина</button>
      </div>
      <ListField label="Найти" hint="Через запятую." value={data.expected.find} onValue={(find) => patch({ expected: { ...data.expected, find } })} />
      <label className="fieldset">
        <span className="fieldset-legend">Подсказки (по строкам: модель → оси → закон → проверка)</span>
        <textarea className="textarea min-h-24" value={data.hints.join("\n")} onChange={(event) => patch({ hints: event.target.value.split("\n") })} />
      </label>
      {prose ? (
        <label className="fieldset">
          <span className="fieldset-legend">Текст решения. Пропуск: [[id блока]]</span>
          <textarea className="textarea min-h-32" value={proseText} onChange={(event) => applyProse(event.target.value)} />
        </label>
      ) : (
      <div>
        <p className="fieldset-legend px-0 py-1">Этапы</p>
        {data.solutionSteps.map((step, index) => (
          <div key={step.id} className="grid gap-1 mb-2">
            <textarea className="textarea" value={step.prompt} onChange={(event) => patch({ solutionSteps: data.solutionSteps.map((item, i) => i === index ? { ...item, prompt: event.target.value } : item) })} />
            <select className="select select-sm" value={step.expectedBlockId ?? ""} onChange={(event) => patch({ solutionSteps: data.solutionSteps.map((item, i) => i === index ? { ...item, expectedBlockId: event.target.value || undefined } : item) })}>
              <option value="">Без пропуска</option>
              {data.blocks.map((block) => <option key={block.id} value={block.id}>{block.id}</option>)}
            </select>
          </div>
        ))}
        <button className="btn btn-outline btn-xs" type="button" onClick={() => patch({ solutionSteps: [...data.solutionSteps, { id: `step-${Date.now().toString(36)}`, prompt: "" }] })}><IconPlus className="size-3" /> Этап</button>
      </div>
      )}
      <div>
        <p className="fieldset-legend px-0 py-1">Блоки и дистракторы</p>
        {data.blocks.map((block, index) => (
          <BlockRow key={block.id} block={block} onChange={(next) => patch({ blocks: data.blocks.map((item, i) => i === index ? next : item) })} onMove={(dir) => {
            const other = index + dir;
            if (other < 0 || other >= data.blocks.length) return;
            const blocks = [...data.blocks];
            [blocks[index], blocks[other]] = [blocks[other]!, blocks[index]!];
            patch({ blocks });
          }} onRemove={() => patch({ blocks: data.blocks.filter((_, i) => i !== index) })} />
        ))}
        <button className="btn btn-outline btn-xs" type="button" onClick={() => patch({ blocks: [...data.blocks, { id: `block-${Date.now().toString(36)}`, kind: "text", content: "" }] })}>Блок</button>
      </div>
      <label className="fieldset">
        <span className="fieldset-legend">Порядок верных блоков (id через запятую)</span>
        <input className="input input-sm" value={data.expected.solutionBlockIds.join(", ")} onChange={(event) => patch({ expected: { ...data.expected, solutionBlockIds: event.target.value.split(",").map((id) => id.trim()).filter(Boolean) } })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="fieldset"><span className="fieldset-legend">Ответ</span><input className="input input-sm" value={data.expected.answer.value} onChange={(event) => patch({ expected: { ...data.expected, answer: { ...data.expected.answer, value: event.target.value } } })} /></label>
        <label className="fieldset"><span className="fieldset-legend">Единица</span><input className="input input-sm" value={data.expected.answer.unit} onChange={(event) => patch({ expected: { ...data.expected, answer: { ...data.expected.answer, unit: event.target.value } } })} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-xs btn-outline" type="button" onClick={() => runWalkthrough("correct")}>Как ученик: верно</button>
        <button className="btn btn-xs btn-outline" type="button" onClick={() => runWalkthrough("partial")}>Неполно</button>
        <button className="btn btn-xs btn-outline" type="button" onClick={() => runWalkthrough("wrong")}>С дистрактором</button>
      </div>
      {walk && <p className="opacity-70">{walk}</p>}
      <p className="opacity-70">Проверка: {validation.configured ? (validation.complete ? "эталон собирается" : "есть незакрытые поля") : "эталон ещё не задан"}.</p>
    </div>
  );

  function patchGiven(index: number, row: ExpectedQuantity) {
    patch({ expected: { ...data.expected, given: data.expected.given.map((item, i) => i === index ? row : item) } });
  }

  function applyProse(text: string) {
    const steps = text.split(/\n{2,}/).map((chunk, index) => {
      const match = chunk.match(/\[\[([a-zA-Z0-9._-]+)\]\]/);
      const prompt = chunk.replace(/\[\[[a-zA-Z0-9._-]+\]\]/g, "").trim();
      return { id: data.solutionSteps[index]?.id ?? `step-${index + 1}`, prompt, expectedBlockId: match?.[1] };
    });
    patch({ solutionSteps: steps });
  }
}

function BlockRow({ block, onChange, onMove, onRemove }: { block: SolutionBlock; onChange: (block: SolutionBlock) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void }) {
  return (
    <div className="join w-full mb-1">
      <input className="input input-sm join-item w-24 font-mono" value={block.id} onChange={(event) => onChange({ ...block, id: event.target.value })} />
      <select className="select select-sm join-item" value={block.kind} onChange={(event) => onChange({ ...block, kind: event.target.value as SolutionBlock["kind"] })}>
        <option value="text">текст</option>
        <option value="formula">формула</option>
      </select>
      <input className="input input-sm join-item w-full" value={block.content} onChange={(event) => onChange({ ...block, content: event.target.value })} />
      <button className="btn btn-sm join-item" type="button" onClick={() => onMove(-1)}><IconArrowUp className="size-3" /></button>
      <button className="btn btn-sm join-item" type="button" onClick={() => onMove(1)}><IconArrowDown className="size-3" /></button>
      <button className="btn btn-sm join-item" type="button" onClick={onRemove}><IconX className="size-3" /></button>
    </div>
  );
}
