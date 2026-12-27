import { useEffect, useMemo, useRef, useState } from "react";
import {
  identifierToLatex,
  siConversionRequired,
  solutionSlotIds,
  validateTaskSolution,
  type TaskSolutionData,
  type TaskSolutionValidation,
} from "../../scripts/physics/task-solution-model.ts";
import { parsePrompt } from "../../scripts/physics/task-solution-text.ts";
import { stickyPaletteTranslation } from "../../scripts/physics/sticky-palette.ts";
import { filterUnitSuggestions } from "../../scripts/physics/unit-catalog.ts";
import {
  firstEmptySolutionSlot,
  placeSolutionBlock,
  removeSolutionBlock,
  solutionStepsComplete,
  stepSlotRange,
  visibleSolutionStepCount,
} from "../../lib/homework/guided-progress.ts";
import { BlockContent, Latex } from "../tasks/ui.tsx";

type Props = {
  data: TaskSolutionData;
  reveal: boolean;
  locked: boolean;
  onChange: (next: TaskSolutionData) => void;
  onCheck: () => void;
};

function fieldState(reveal: boolean, state: string | undefined) {
  if (!reveal) return undefined;
  return state === "correct" ? "correct" : "incorrect";
}

function UnitField({
  value,
  disabled,
  label,
  onChange,
}: {
  value: string;
  disabled: boolean;
  label: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const suggestions = useMemo(() => filterUnitSuggestions(value), [value]);
  return (
    <div className="relative min-w-0">
      <input
        className="input w-full min-w-0"
        value={value}
        disabled={disabled}
        aria-label={label}
        placeholder="единица"
        onChange={(event) => { onChange(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
      />
      {open && suggestions.length > 0 && (
        <ul className="menu absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-box border border-base-content/15 bg-base-100 p-1 shadow">
          {suggestions.map((unit) => (
            <li key={unit.symbol}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(unit.symbol); setOpen(false); }}>
                {unit.symbol} · {unit.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HomeworkSolutionForm({ data, reveal, locked, onChange, onCheck }: Props) {
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [siOffscreen, setSiOffscreen] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const siRef = useRef<HTMLElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  const firstStepRef = useRef<HTMLElement>(null);
  const validation: TaskSolutionValidation | null = reveal ? validateTaskSolution(data) : null;
  const visibleCount = visibleSolutionStepCount(data);
  const used = new Set(data.assembledBlockIds.filter(Boolean));
  const available = data.blocks.filter((block) => !used.has(block.id));
  const showAnswer = solutionStepsComplete(data);
  const givenRows = data.givenRows.filter((row) => row.symbol);
  const findRows = data.findRows.filter((row) => row.symbol);
  const answerSymbol = findRows[0]?.symbol || data.expected.find[0] || "";

  useEffect(() => {
    const pane = siRef.current;
    if (!pane) return;
    const observer = new IntersectionObserver(([entry]) => {
      setSiOffscreen(!entry?.isIntersecting);
    }, { threshold: 0.35 });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [givenRows.length]);

  useEffect(() => {
    const palette = paletteRef.current;
    const firstStep = firstStepRef.current;
    if (!palette || !firstStep) return;
    const update = () => {
      palette.style.transform = "";
      const natural = palette.getBoundingClientRect();
      const mobile = window.matchMedia("(max-width: 980px)").matches;
      const viewportBottom = window.innerHeight - (mobile ? 70 : 12);
      const translateY = stickyPaletteTranslation(natural.top, natural.bottom, viewportBottom, firstStep.getBoundingClientRect().bottom);
      palette.style.transform = translateY < -0.5 ? `translateY(${translateY}px)` : "";
      palette.classList.toggle("is-stuck", translateY < -0.5);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      palette.style.transform = "";
      palette.classList.remove("is-stuck");
    };
  }, [locked, visibleCount, available.map((block) => block.id).join("|")]);

  const openSi = () => {
    const pane = siRef.current;
    const track = trackRef.current;
    if (track && pane && track.scrollWidth > track.clientWidth + 8) {
      track.scrollTo({ left: pane.offsetLeft - track.offsetLeft, behavior: "smooth" });
    }
    pane?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  };

  const commit = (mutate: (draft: TaskSolutionData) => void) => {
    if (locked) return;
    const next = structuredClone(data);
    mutate(next);
    onChange(next);
  };

  const fillSlot = (blockId: string) => {
    const target = activeSlot ?? firstEmptySolutionSlot(data);
    commit((draft) => placeSolutionBlock(draft, blockId, target));
    setActiveSlot(null);
  };

  return (
    <div className="grid gap-4">
      <div ref={trackRef} className="homework-given-track" aria-label="Дано и СИ">
        <section className="homework-given-pane">
          <h3 className="text-lg">Дано</h3>
          {givenRows.map((row) => (
            <div key={row.id} className="homework-quantity-row" data-state={fieldState(reveal, validation?.given[row.id])}>
              <Latex source={identifierToLatex(row.symbol)} />
              <span>=</span>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(5.5rem,7rem)] gap-2">
                <input
                  className="input w-full min-w-0"
                  value={row.value}
                  disabled={locked}
                  aria-label={`Значение ${row.symbol}`}
                  onChange={(event) => commit((draft) => {
                    const target = draft.givenRows.find((item) => item.id === row.id);
                    if (target) target.value = event.target.value;
                  })}
                />
                <UnitField
                  value={row.unit}
                  disabled={locked}
                  label={`Единица ${row.symbol}`}
                  onChange={(unit) => commit((draft) => {
                    const target = draft.givenRows.find((item) => item.id === row.id);
                    if (target) target.unit = unit;
                  })}
                />
              </div>
            </div>
          ))}
          <div className="homework-si-jump-slot">
            <button
              className={`btn btn-sm homework-si-jump${siOffscreen ? "" : " invisible"}`}
              type="button"
              disabled={!siOffscreen}
              onClick={openSi}
            >
              Заполнить в СИ
            </button>
          </div>
        </section>
        <section ref={siRef} className="homework-given-pane" id="homework-si">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg">СИ</h3>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              disabled={locked}
              onClick={() => commit((draft) => {
                for (const row of draft.siRows) {
                  const numeric = Number(row.coefficient.replace(",", "."));
                  if (!Number.isFinite(numeric) || numeric === 0) continue;
                  if (draft.siMode === "decimal") {
                    const exponent = Math.floor(Math.log10(Math.abs(numeric)));
                    row.coefficient = String(numeric / 10 ** exponent).replace(".", ",");
                    row.exponent = exponent;
                  } else {
                    row.coefficient = String(numeric * 10 ** row.exponent).replace(".", ",");
                    row.exponent = 0;
                  }
                }
                draft.siMode = draft.siMode === "decimal" ? "scientific" : "decimal";
              })}
            >
              {data.siMode === "scientific" ? "×10ⁿ" : "123"}
            </button>
          </div>
          {givenRows.map((row) => {
            const si = data.siRows.find((item) => item.sourceId === row.id) || { sourceId: row.id, coefficient: "", exponent: 0, unit: "" };
            const expected = data.expected.given.find((item) => item.symbol.replace(/[\s_{}\\]/g, "") === row.symbol.replace(/[\s_{}\\]/g, ""));
            const required = expected ? siConversionRequired(expected) : false;
            return (
              <div key={row.id} className="homework-quantity-row" data-state={fieldState(reveal, validation?.si[row.id] ?? (required ? "incorrect" : undefined))}>
                <Latex source={identifierToLatex(row.symbol)} />
                <span>=</span>
                <div className={`homework-si-fields${data.siMode === "scientific" ? " is-scientific" : ""}`}>
                  <input
                    className="input w-full min-w-0"
                    value={si.coefficient}
                    disabled={locked}
                    aria-label={`СИ ${row.symbol}`}
                    onChange={(event) => commit((draft) => {
                      const target = draft.siRows.find((item) => item.sourceId === row.id);
                      if (target) target.coefficient = event.target.value;
                      else draft.siRows.push({ sourceId: row.id, coefficient: event.target.value, exponent: 0, unit: "" });
                    })}
                  />
                  {data.siMode === "scientific" && (
                    <input
                      className="input w-16 min-w-0"
                      type="number"
                      min={-24}
                      max={24}
                      value={si.exponent}
                      disabled={locked}
                      aria-label={`Степень десяти ${row.symbol}`}
                      onChange={(event) => commit((draft) => {
                        const target = draft.siRows.find((item) => item.sourceId === row.id);
                        if (target) target.exponent = Number(event.target.value) || 0;
                      })}
                    />
                  )}
                  <UnitField
                    value={si.unit}
                    disabled={locked}
                    label={`Единица СИ ${row.symbol}`}
                    onChange={(unit) => commit((draft) => {
                      const target = draft.siRows.find((item) => item.sourceId === row.id);
                      if (target) target.unit = unit;
                      else draft.siRows.push({ sourceId: row.id, coefficient: "", exponent: 0, unit });
                    })}
                  />
                </div>
              </div>
            );
          })}
          <div className="homework-si-jump-slot" aria-hidden="true">
            <span className="btn btn-sm invisible">Заполнить в СИ</span>
          </div>
        </section>
      </div>

      {findRows.length > 0 && (
        <section className="homework-given-pane homework-find-pane">
          <h3 className="text-lg">Найти</h3>
          {findRows.map((row) => (
            <div key={row.id} className="homework-quantity-row" data-state={fieldState(reveal, validation?.find[row.id])}>
              <Latex source={identifierToLatex(row.symbol)} />
              <span>— ?</span>
            </div>
          ))}
        </section>
      )}

      <section className="grid gap-3">
        <h3 className="homework-solution-title text-lg">Решение</h3>
        <div className="homework-steps">
          {data.solutionSteps.slice(0, visibleCount).map((step, stepIndex) => {
            const { start } = stepSlotRange(data.solutionSteps, stepIndex);
            let slotCursor = start;
            return (
              <article key={step.id} ref={stepIndex === 0 ? firstStepRef : undefined} className="homework-step">
                <span className="homework-step-number">{stepIndex + 1}</span>
                <div className="grid gap-2 leading-relaxed">
                  {parsePrompt(step.prompt).map((line, lineIndex) => {
                    if (line.block) {
                      const index = slotCursor;
                      slotCursor += 1;
                      return <Slot key={lineIndex} data={data} index={index} block wide active={activeSlot === index} reveal={reveal} locked={locked} onSelect={() => setActiveSlot(index)} onClear={() => commit((draft) => removeSolutionBlock(draft, index))} />;
                    }
                    return (
                      <p key={lineIndex}>
                        {line.segments.map((segment, segmentIndex) => {
                          if (segment.type === "text") return <span key={segmentIndex}>{segment.value}</span>;
                          if (segment.type === "math") return <Latex key={segmentIndex} source={segment.latex} />;
                          const index = slotCursor;
                          slotCursor += 1;
                          return <Slot key={segmentIndex} data={data} index={index} active={activeSlot === index} reveal={reveal} locked={locked} onSelect={() => setActiveSlot(index)} onClear={() => commit((draft) => removeSolutionBlock(draft, index))} />;
                        })}
                      </p>
                    );
                  })}
                  {step.expectedBlockId && !parsePrompt(step.prompt).some((line) => line.segments.some((segment) => segment.type === "slot")) && (
                    <Slot data={data} index={start} block wide active={activeSlot === start} reveal={reveal} locked={locked} onSelect={() => setActiveSlot(start)} onClear={() => commit((draft) => removeSolutionBlock(draft, start))} />
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {available.length > 0 && !locked && (
          <div
            ref={paletteRef}
            className="homework-palette"
            aria-label="Блоки решения"
            style={{ gridTemplateRows: `repeat(${Math.min(3, available.length)}, auto)` }}
          >
            {available.map((block) => (
              <button key={block.id} className={`btn homework-block${block.kind === "formula" ? " is-formula" : ""}`} type="button" onClick={() => fillSlot(block.id)}>
                <BlockContent kind={block.kind} content={block.content} />
              </button>
            ))}
          </div>
        )}
      </section>

      {showAnswer && (
        <section className="homework-answer grid gap-3 rounded-box border border-base-content/15 bg-base-200 p-4" data-state={fieldState(reveal, validation?.answer)}>
          <h3 className="text-lg">Ответ</h3>
          <div className="homework-quantity-row">
            {answerSymbol ? <Latex source={identifierToLatex(answerSymbol)} /> : <span>Ответ</span>}
            <span>=</span>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(5.5rem,7rem)] gap-2">
              <input
                className="input w-full min-w-0"
                value={data.answer.value}
                disabled={locked}
                aria-label="Значение ответа"
                onChange={(event) => commit((draft) => { draft.answer.value = event.target.value; })}
              />
              <UnitField
                value={data.answer.unit}
                disabled={locked}
                label="Единица ответа"
                onChange={(unit) => commit((draft) => { draft.answer.unit = unit; })}
              />
            </div>
          </div>
          <button className="btn w-fit" type="button" disabled={locked} onClick={onCheck}>Проверить</button>
        </section>
      )}
      <div className="homework-solver-end" aria-hidden="true" />
    </div>
  );
}

function Slot({
  data,
  index,
  block,
  wide,
  active,
  reveal,
  locked,
  onSelect,
  onClear,
}: {
  data: TaskSolutionData;
  index: number;
  block?: boolean;
  wide?: boolean;
  active: boolean;
  reveal: boolean;
  locked: boolean;
  onSelect: () => void;
  onClear: () => void;
}) {
  const blockId = data.assembledBlockIds[index];
  const filled = blockId ? data.blocks.find((item) => item.id === blockId) : undefined;
  const expected = solutionSlotIds(data.solutionSteps)[index];
  const incorrect = Boolean(filled && expected && filled.id !== expected);
  const correct = reveal && validateTaskSolution(data).solution === "correct" && Boolean(filled && expected && filled.id === expected);
  return (
    <button
      type="button"
      className={`homework-slot${wide || block ? " is-block" : ""}${filled?.kind === "formula" ? " is-formula" : ""}${active ? " is-active" : ""}${incorrect ? " is-incorrect" : ""}${correct ? " is-correct" : ""}`}
      disabled={locked}
      aria-label={filled ? undefined : wide || block ? "Пропуск для блока" : "Пропуск"}
      onClick={() => { if (filled) onClear(); else onSelect(); }}
    >
      {filled ? <BlockContent kind={filled.kind} content={filled.content} /> : wide || block ? <span className="opacity-60">блок</span> : null}
    </button>
  );
}
