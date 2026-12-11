import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { catalogFilterTopics } from "../../data/itemCatalog.ts";
import { catalogSections, visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import type { ApiClient } from "../../lib/gamification/api.ts";
import { ApiClientError } from "../../lib/gamification/api.ts";
import { clozePartsToText, clozeTextToParts, ensureBlanksForParts, insertBlankMarker, nextBlankId, slugTermId } from "../../lib/bank/cloze.ts";
import { BANK_KIND_TITLES } from "../../lib/bank/format.ts";
import { emptyPayload, validateBankItemInput, BankValidationError } from "../../lib/bank/validate.ts";
import type { BankItem, BankKind, BankSource, BoardPayload, ClozePayload, MatchPayload, MultiPayload, NumberPayload, SinglePayload } from "../../lib/bank/types.ts";
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from "./icons.tsx";
import { Field, ListField, ModalShell } from "./ui.tsx";

type Tab = "statement" | "answer" | "meta";

const STATEMENT_KEYS = new Set(["id", "kind", "title", "statement", "explanation"]);

function newId(kind: BankKind) {
  return `${kind}-${Date.now().toString(36)}`;
}

export function emptyItem(kind: BankKind): BankItem {
  return {
    id: newId(kind),
    kind,
    revision: 1,
    status: "draft",
    title: "",
    statement: "",
    explanation: "",
    node: "",
    sectionId: "mechanics",
    topicIds: [],
    skillIds: [],
    tags: [],
    typicalErrors: [],
    inVariablePools: kind !== "board",
    source: { type: "author", title: "" },
    payload: emptyPayload(kind),
    sceneKind: kind === "board" ? "statement" : undefined,
  };
}

function tabOfKey(key: string): Tab {
  if (key.startsWith("payload")) return "answer";
  return STATEMENT_KEYS.has(key) ? "statement" : "meta";
}

export function TaskEditor({
  item, api, base, creating = false, dirtyRef, onClose, onSaved,
}: {
  item: BankItem;
  api: ApiClient;
  base: string;
  creating?: boolean;
  dirtyRef?: RefObject<boolean>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<BankItem>(item);
  const initial = useRef(JSON.stringify(item));
  const [tab, setTab] = useState<Tab>("statement");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<BankItem | null>(null);
  const isNew = creating;

  useEffect(() => {
    if (dirtyRef) dirtyRef.current = JSON.stringify(draft) !== initial.current;
  }, [draft, dirtyRef]);
  useEffect(() => () => { if (dirtyRef) dirtyRef.current = false; }, [dirtyRef]);

  const patch = (next: Partial<BankItem>) => setDraft((prev) => ({ ...prev, ...next }));
  const setPayload = (payload: BankItem["payload"]) => patch({ payload });

  async function save(status: BankItem["status"], overwrite = false) {
    setBusy(true);
    setError("");
    setFields({});
    try {
      const body = validateBankItemInput({ ...draft, status });
      if (isNew) await api.createBankItem(body);
      else await api.updateBankItem(draft.id, { ...body, baseRevision: overwrite && conflict ? conflict.revision : draft.revision });
      if (dirtyRef) dirtyRef.current = false;
      onSaved();
      onClose();
    } catch (reason) {
      if (reason instanceof BankValidationError) {
        setFields(reason.fields);
        setError(reason.message);
        const first = Object.keys(reason.fields)[0];
        if (first) setTab(tabOfKey(first));
      } else if (reason instanceof ApiClientError && reason.status === 409 && !isNew) {
        try {
          const latest = await api.bankItem(draft.id);
          setConflict(latest.item);
          setError("Задачу уже изменили в другом окне. Можно загрузить свежую версию или перезаписать её своей.");
        } catch {
          setError(reason.message);
        }
      } else {
        setError(reason instanceof Error ? reason.message : "Не удалось сохранить");
      }
    } finally {
      setBusy(false);
    }
  }

  const tabErrors = useMemo(() => {
    const counts: Record<Tab, number> = { statement: 0, answer: 0, meta: 0 };
    for (const key of Object.keys(fields)) counts[tabOfKey(key)] += 1;
    return counts;
  }, [fields]);

  const tabs = (
    <div role="tablist" className="tabs tabs-border">
      {([["statement", "Условие"], ["answer", "Ответ"], ["meta", "Метаданные"]] as const).map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} type="button" className={`tab gap-2 ${tab === id ? "tab-active" : ""}`} onClick={() => setTab(id)}>
          {label}
          {tabErrors[id] > 0 && <span className="badge badge-error badge-xs">{tabErrors[id]}</span>}
        </button>
      ))}
    </div>
  );

  const banner = (error || conflict) && (
    <div className="alert alert-error items-start" role="alert">
      <div className="grid gap-2">
        <span>{error}</span>
        {conflict && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-outline btn-sm" type="button" onClick={() => { setDraft(conflict); initial.current = JSON.stringify(conflict); setConflict(null); setError(""); }}>Загрузить свежую версию</button>
            <button className="btn btn-sm" type="button" disabled={busy} onClick={() => void save(draft.status, true)}>Перезаписать моей</button>
          </div>
        )}
      </div>
    </div>
  );

  const published = draft.status === "published" && !isNew;
  const footer = (
    <>
      <button className="btn btn-ghost" type="button" onClick={onClose}>Отмена</button>
      {draft.status === "archived" ? (
        <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void save("archived")}>Сохранить</button>
      ) : published ? (
        <>
          <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void save("draft")}>Снять с публикации</button>
          <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void save("published")}>Сохранить</button>
        </>
      ) : (
        <>
          <button className="btn btn-outline" type="button" disabled={busy} onClick={() => void save("draft")}>Сохранить черновик</button>
          <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void save("published")}>Опубликовать</button>
        </>
      )}
    </>
  );

  return (
    <ModalShell
      eyebrow={isNew ? `Новая задача · ${BANK_KIND_TITLES[draft.kind]}` : `Правка · ${draft.id} · ревизия ${draft.revision}`}
      title={draft.title || "Без названия"}
      onClose={onClose}
      tabs={tabs}
      banner={banner || undefined}
      footer={footer}
    >
      {tab === "statement" && (
        <div className="grid gap-3">
          <Field label="Название" error={fields.title}>
            <input className="input w-full" value={draft.title} onChange={(event) => patch({ title: event.target.value })} />
          </Field>
          {isNew && (
            <Field label="Идентификатор" error={fields.id} hint="Латиница, цифры, точка, дефис. Менять после создания нельзя: на него ссылаются домашки и доски.">
              <input className="input w-full font-mono" value={draft.id} onChange={(event) => patch({ id: event.target.value.trim().toLowerCase() })} />
            </Field>
          )}
          <Field label="Условие" error={fields.statement}>
            <textarea className="textarea min-h-36 w-full" value={draft.statement} onChange={(event) => patch({ statement: event.target.value })} />
          </Field>
          <Field label="Пояснение / разбор" hint="Показывается ученику по кнопке «?» после ответа." error={fields.explanation}>
            <textarea className="textarea min-h-24 w-full" value={draft.explanation} onChange={(event) => patch({ explanation: event.target.value })} />
          </Field>
        </div>
      )}
      {tab === "answer" && <AnswerFields item={draft} fields={fields} onPayload={setPayload} base={base} dirty={Boolean(dirtyRef?.current)} />}
      {tab === "meta" && <MetaFields item={draft} fields={fields} onChange={patch} />}
    </ModalShell>
  );
}

function AnswerFields({ item, fields, onPayload, base, dirty }: { item: BankItem; fields: Record<string, string>; onPayload: (payload: BankItem["payload"]) => void; base: string; dirty: boolean }) {
  const answerErrors = Object.entries(fields).filter(([key]) => key.startsWith("payload"));
  const summary = answerErrors.length > 0 && (
    <ul className="alert alert-warning alert-soft mb-3 grid gap-1 text-sm" role="alert">
      {answerErrors.map(([key, text]) => <li key={key}>{text}</li>)}
    </ul>
  );
  const hintField = item.kind !== "board" && item.kind !== "custom" ? (
    <Field label="Подсказка до ответа" hint="Необязательно. Появляется по кнопке «?» ещё до проверки.">
      <input className="input w-full" value={(item.payload as { hint?: string }).hint ?? ""} onChange={(event) => onPayload({ ...(item.payload as object), hint: event.target.value || undefined } as BankItem["payload"])} />
    </Field>
  ) : null;

  if (item.kind === "single" || item.kind === "multi") {
    return <div className="grid gap-4">{summary}<ChoiceFields item={item} onPayload={onPayload} />{hintField}</div>;
  }
  if (item.kind === "number") return <div className="grid gap-4">{summary}<NumberFields payload={item.payload as NumberPayload} fields={fields} onPayload={onPayload} />{hintField}</div>;
  if (item.kind === "cloze") return <div className="grid gap-4">{summary}<ClozeFields payload={item.payload as ClozePayload} onPayload={onPayload} />{hintField}</div>;
  if (item.kind === "match") return <div className="grid gap-4">{summary}<MatchFields payload={item.payload as MatchPayload} onPayload={onPayload} />{hintField}</div>;
  if (item.kind === "board") {
    const payload = item.payload as BoardPayload;
    return (
      <div className="grid gap-4">
        <Field label="Ответ" hint="Короткая запись: число и единица, как в бланке.">
          <input className="input w-full" value={payload.answer} onChange={(event) => onPayload({ ...payload, answer: event.target.value })} />
        </Field>
        <Field label="Эталон решения" hint="По одной строке на шаг; виден преподавателю при проверке.">
          <textarea className="textarea min-h-32 w-full" value={payload.solution.join("\n")} onChange={(event) => onPayload({ ...payload, solution: event.target.value.split("\n") })} />
        </Field>
        <div className="rounded-box border border-base-content/15 p-3">
          <p className="mb-2">Рисунок и шаблон решения правятся на доске.</p>
          {dirty && <p className="mb-2 text-sm text-warning">Сначала сохраните задачу, затем откройте доску — несохранённые правки текста не переносятся.</p>}
          <a className={`btn btn-outline ${dirty ? "btn-disabled" : ""}`} aria-disabled={dirty} href={dirty ? undefined : `${base}canvas/?edit=${encodeURIComponent(item.id)}`}>Править на доске</a>
        </div>
      </div>
    );
  }
  return <p>Особые механики задаются кодом платформы. Здесь можно править только метаданные.</p>;
}

function ChoiceFields({ item, onPayload }: { item: BankItem; onPayload: (payload: BankItem["payload"]) => void }) {
  const payload = item.payload as SinglePayload | MultiPayload;
  const multi = item.kind === "multi";
  const answers = new Set(multi ? (payload as MultiPayload).answers : [(payload as SinglePayload).answer]);
  const write = (options: string[], nextAnswers: number[]) => {
    if (multi) onPayload({ ...(payload as MultiPayload), options, answers: [...new Set(nextAnswers)].filter((index) => index >= 0 && index < options.length).sort((a, b) => a - b) });
    else onPayload({ ...(payload as SinglePayload), options, answer: Math.max(0, Math.min(nextAnswers[0] ?? 0, options.length - 1)) });
  };
  const toggle = (index: number) => {
    if (multi) write(payload.options, answers.has(index) ? [...answers].filter((value) => value !== index) : [...answers, index]);
    else write(payload.options, [index]);
  };
  const move = (index: number, dir: -1 | 1) => {
    const other = index + dir;
    if (other < 0 || other >= payload.options.length) return;
    const options = [...payload.options];
    [options[index], options[other]] = [options[other]!, options[index]!];
    const remap = (value: number) => (value === index ? other : value === other ? index : value);
    write(options, [...answers].map(remap));
  };
  const remove = (index: number) => {
    const options = payload.options.filter((_, i) => i !== index);
    write(options, [...answers].filter((value) => value !== index).map((value) => (value > index ? value - 1 : value)));
  };
  return (
    <Field as="div" label={multi ? "Варианты · отметьте все верные" : "Варианты · отметьте один верный"}>
      <div className="grid gap-2">
        {payload.options.map((option, index) => (
          <div key={index} className="join w-full">
            <label className={`btn join-item btn-square ${answers.has(index) ? "btn-primary" : "btn-outline"}`} title="Верный ответ">
              <input
                type={multi ? "checkbox" : "radio"}
                name="correct"
                className="sr-only"
                aria-label={`Вариант ${index + 1} верный`}
                checked={answers.has(index)}
                onChange={() => toggle(index)}
              />
              <span aria-hidden="true">{answers.has(index) ? "✓" : index + 1}</span>
            </label>
            <input className="input join-item w-full" aria-label={`Вариант ${index + 1}`} value={option} onChange={(event) => write(payload.options.map((value, i) => (i === index ? event.target.value : value)), [...answers])} />
            <button className="btn btn-outline join-item btn-square" type="button" onClick={() => move(index, -1)} aria-label="Выше" disabled={index === 0}><IconArrowUp className="size-4" /></button>
            <button className="btn btn-outline join-item btn-square" type="button" onClick={() => move(index, 1)} aria-label="Ниже" disabled={index === payload.options.length - 1}><IconArrowDown className="size-4" /></button>
            <button className="btn btn-outline join-item btn-square" type="button" onClick={() => remove(index)} aria-label="Удалить вариант" disabled={payload.options.length <= 2}><IconX className="size-4" /></button>
          </div>
        ))}
        <button className="btn btn-outline btn-sm w-fit" type="button" onClick={() => write([...payload.options, ""], [...answers])}><IconPlus className="size-4" /> Вариант</button>
      </div>
    </Field>
  );
}

function parseDecimal(text: string): number | undefined {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return undefined;
  const value = Number(trimmed);
  return Number.isNaN(value) ? Number.NaN : value;
}

/** Числовое поле хранит набранный текст: «1,» и «0.» не должны схлопываться при вводе. */
function NumField({ label, value, onValue, error, hint, placeholder }: { label: string; value: number | undefined; onValue: (value: number | undefined) => void; error?: string; hint?: string; placeholder?: string }) {
  const [text, setText] = useState(value === undefined || Number.isNaN(value) ? "" : String(value).replace(".", ","));
  useEffect(() => {
    const current = parseDecimal(text);
    const same = current === value || (Number.isNaN(current) && Number.isNaN(value));
    if (!same) setText(value === undefined || Number.isNaN(value) ? "" : String(value).replace(".", ","));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps -- синхронизация только при внешней смене значения
  return (
    <Field label={label} error={error} hint={hint}>
      <input className="input w-full" inputMode="decimal" placeholder={placeholder} value={text} onChange={(event) => { setText(event.target.value); onValue(parseDecimal(event.target.value)); }} />
    </Field>
  );
}

function NumberFields({ payload, fields, onPayload }: { payload: NumberPayload; fields: Record<string, string>; onPayload: (payload: BankItem["payload"]) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <NumField label="Верное значение" value={payload.value} error={fields["payload.value"]} onValue={(value) => onPayload({ ...payload, value: value as number })} />
      <Field label="Единица">
        <input className="input w-full" placeholder="м/с" value={payload.unit ?? ""} onChange={(event) => onPayload({ ...payload, unit: event.target.value || undefined })} />
      </Field>
      <NumField label="Абсолютный допуск" hint="Например, 0,1" value={payload.absTolerance} error={fields["payload.absTolerance"]} onValue={(value) => onPayload({ ...payload, absTolerance: value })} />
      <NumField label="Относительный допуск" hint="Доля от 0 до 1: 0,05 = 5 %" value={payload.relTolerance} error={fields["payload.relTolerance"]} onValue={(value) => onPayload({ ...payload, relTolerance: value })} />
      <Field label="Подсказка о формате" className="sm:col-span-2" hint="Например: «ответ округлите до десятых».">
        <input className="input w-full" value={payload.format ?? ""} onChange={(event) => onPayload({ ...payload, format: event.target.value || undefined })} />
      </Field>
    </div>
  );
}

function ClozeFields({ payload, onPayload }: { payload: ClozePayload; onPayload: (payload: BankItem["payload"]) => void }) {
  const [source, setSource] = useState(() => clozePartsToText(payload.parts));
  const area = useRef<HTMLTextAreaElement>(null);
  const applyText = (next: string) => {
    setSource(next);
    const parts = clozeTextToParts(next);
    onPayload({ ...payload, parts, blanks: ensureBlanksForParts(parts, payload.blanks, payload.terms) });
  };
  const addTerm = () => {
    const taken = new Set(payload.terms.map((term) => term.id));
    onPayload({ ...payload, terms: [...payload.terms, { id: slugTermId("term", taken), label: "" }] });
  };
  const renameTerm = (index: number, id: string) => {
    const old = payload.terms[index]!.id;
    const swap = (value: string) => (value === old ? id : value);
    onPayload({
      ...payload,
      terms: payload.terms.map((term, i) => (i === index ? { ...term, id } : term)),
      blanks: payload.blanks.map((blank) => ({ ...blank, correct: swap(blank.correct), choices: blank.choices?.map(swap) })),
    });
  };
  const removeTerm = (index: number) => {
    const old = payload.terms[index]!.id;
    const terms = payload.terms.filter((_, i) => i !== index);
    onPayload({
      ...payload,
      terms,
      blanks: payload.blanks.map((blank) => ({
        ...blank,
        correct: blank.correct === old ? (terms[0]?.id ?? "") : blank.correct,
        choices: blank.choices?.filter((choice) => choice !== old),
      })),
    });
  };
  const toggleChoice = (blankId: string, termId: string) => {
    onPayload({
      ...payload,
      blanks: payload.blanks.map((blank) => {
        if (blank.id !== blankId) return blank;
        const current = new Set(blank.choices ?? payload.terms.map((term) => term.id));
        if (current.has(termId)) current.delete(termId); else current.add(termId);
        current.add(blank.correct);
        const all = payload.terms.every((term) => current.has(term.id));
        return { ...blank, choices: all ? undefined : [...current] };
      }),
    });
  };
  return (
    <div className="grid gap-4">
      <Field label="Текст с пропусками" hint="Пропуск записывается как [[b1]]. Выделите слово и нажмите кнопку ниже.">
        <textarea ref={area} className="textarea min-h-32 w-full font-mono" value={source} onChange={(event) => applyText(event.target.value)} />
      </Field>
      <button
        className="btn btn-outline btn-sm w-fit"
        type="button"
        onClick={() => {
          const node = area.current;
          if (!node) return;
          applyText(insertBlankMarker(source, node.selectionStart, node.selectionEnd, nextBlankId(payload.blanks.map((blank) => blank.id))));
        }}
      >
        Сделать выделенное пропуском
      </button>
      <Field as="div" label="Пул терминов" hint="Слова, из которых ученик выбирает. Идентификатор — короткая латиница.">
        <div className="grid gap-1">
          {payload.terms.map((term, index) => (
            <div key={index} className="join w-full">
              <input className="input join-item w-28 font-mono" aria-label="Идентификатор термина" value={term.id} onChange={(event) => renameTerm(index, event.target.value.trim())} />
              <input className="input join-item w-full" aria-label="Слово" value={term.label} onChange={(event) => onPayload({ ...payload, terms: payload.terms.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)) })} />
              <button className="btn btn-outline join-item btn-square" type="button" aria-label="Удалить термин" onClick={() => removeTerm(index)} disabled={payload.terms.length <= 2}><IconX className="size-4" /></button>
            </div>
          ))}
          <button className="btn btn-outline btn-sm w-fit" type="button" onClick={addTerm}><IconPlus className="size-4" /> Термин</button>
        </div>
      </Field>
      {payload.blanks.length > 0 && (
        <Field as="div" label="Пропуски" hint="Верный термин и варианты, которые увидит ученик. Без отметок — все термины пула.">
          <div className="grid gap-3">
            {payload.blanks.map((blank) => (
              <div key={blank.id} className="rounded-box border border-base-content/15 p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="badge badge-outline font-mono">{blank.id}</span>
                  <select className="select select-sm w-auto" aria-label={`Верный термин для ${blank.id}`} value={blank.correct} onChange={(event) => onPayload({ ...payload, blanks: payload.blanks.map((item) => (item.id === blank.id ? { ...item, correct: event.target.value } : item)) })}>
                    {payload.terms.map((term) => <option key={term.id} value={term.id}>{term.label || term.id}</option>)}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  {payload.terms.map((term) => {
                    const on = !blank.choices || blank.choices.includes(term.id);
                    return (
                      <label key={term.id} className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" className="checkbox checkbox-xs" checked={on} disabled={term.id === blank.correct} onChange={() => toggleChoice(blank.id, term.id)} />
                        {term.label || term.id}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Field>
      )}
    </div>
  );
}

function MatchFields({ payload, onPayload }: { payload: MatchPayload; onPayload: (payload: BankItem["payload"]) => void }) {
  const nextId = (side: "left" | "right") => {
    const taken = new Set(payload[side].map((item) => item.id));
    let n = payload[side].length + 1;
    while (taken.has(String(n))) n += 1;
    return String(n);
  };
  const edit = (side: "left" | "right", index: number, label: string) => {
    onPayload({ ...payload, [side]: payload[side].map((item, i) => (i === index ? { ...item, label } : item)) });
  };
  const add = (side: "left" | "right") => onPayload({ ...payload, [side]: [...payload[side], { id: nextId(side), label: "" }] });
  const remove = (side: "left" | "right", index: number) => {
    const removed = payload[side][index]!;
    const answers = { ...payload.answers };
    if (side === "left") delete answers[removed.id];
    else for (const [key, value] of Object.entries(answers)) if (value === removed.id) delete answers[key];
    onPayload({ ...payload, [side]: payload[side].filter((_, i) => i !== index), answers });
  };
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        {(["left", "right"] as const).map((side) => (
          <Field as="div" key={side} label={side === "left" ? "Слева" : "Справа"}>
            <div className="grid gap-1">
              {payload[side].map((item, index) => (
                <div key={item.id} className="join w-full">
                  <span className="btn btn-outline join-item btn-square pointer-events-none" aria-hidden="true">{item.id}</span>
                  <input className="input join-item w-full" aria-label={`${side === "left" ? "Левая" : "Правая"} позиция ${item.id}`} value={item.label} onChange={(event) => edit(side, index, event.target.value)} />
                  <button className="btn btn-outline join-item btn-square" type="button" aria-label="Удалить" onClick={() => remove(side, index)} disabled={payload[side].length <= 2}><IconX className="size-4" /></button>
                </div>
              ))}
              <button className="btn btn-outline btn-sm w-fit" type="button" onClick={() => add(side)}><IconPlus className="size-4" /> Добавить</button>
            </div>
          </Field>
        ))}
      </div>
      <Field as="div" label="Верные соответствия">
        <div className="grid gap-2">
          {payload.left.map((item) => (
            <div key={item.id} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <span className="min-w-0 break-words">{item.id}. {item.label || "—"}</span>
              <select className="select select-sm w-full" aria-label={`Соответствие для ${item.id}`} value={payload.answers[item.id] ?? ""} onChange={(event) => onPayload({ ...payload, answers: { ...payload.answers, [item.id]: event.target.value } })}>
                <option value="">Выберите…</option>
                {payload.right.map((right) => <option key={right.id} value={right.id}>{right.id}. {right.label || "—"}</option>)}
              </select>
            </div>
          ))}
        </div>
      </Field>
    </div>
  );
}

function MetaFields({ item, fields, onChange }: { item: BankItem; fields: Record<string, string>; onChange: (patch: Partial<BankItem>) => void }) {
  const source = item.source;
  const setSource = (patch: Partial<BankSource>) => onChange({ source: { ...source, ...patch } });
  const [topicQuery, setTopicQuery] = useState("");
  const chosen = new Set(item.topicIds);
  const topics = useMemo(() => {
    const q = topicQuery.trim().toLowerCase();
    return catalogFilterTopics.filter((topic) => chosen.has(topic.id) || !q || topic.title.toLowerCase().includes(q));
  }, [topicQuery, item.topicIds]); // eslint-disable-line react-hooks/exhaustive-deps -- chosen производно от item.topicIds
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Раздел">
        <select className="select w-full" value={item.sectionId} onChange={(event) => onChange({ sectionId: event.target.value as BankItem["sectionId"] })}>
          {catalogSections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
        </select>
      </Field>
      <Field label="Уровень">
        <select className="select w-full" value={item.level ?? ""} onChange={(event) => onChange({ level: event.target.value ? (Number(event.target.value) as 1 | 2 | 3) : undefined })}>
          <option value="">Не задан</option>
          <option value="1">1 · базовый</option>
          <option value="2">2 · средний</option>
          <option value="3">3 · сложный</option>
        </select>
      </Field>
      <Field as="div" label={`Темы${chosen.size ? ` · выбрано ${chosen.size}` : ""}`} className="sm:col-span-2">
        <input className="input input-sm w-full" type="search" placeholder="Найти тему" aria-label="Найти тему" value={topicQuery} onChange={(event) => setTopicQuery(event.target.value)} />
        <div className="max-h-44 overflow-y-auto rounded-box border border-base-content/15 p-2">
          <div className="grid gap-1 sm:grid-cols-2">
            {topics.map((topic) => (
              <label key={topic.id} className="flex items-start gap-2 py-0.5 text-sm">
                <input type="checkbox" className="checkbox checkbox-sm mt-0.5" checked={chosen.has(topic.id)} onChange={() => onChange({ topicIds: chosen.has(topic.id) ? item.topicIds.filter((id) => id !== topic.id) : [...item.topicIds, topic.id] })} />
                <span>{topic.title}</span>
              </label>
            ))}
            {topics.length === 0 && <p className="text-sm opacity-60">Ничего не найдено</p>}
          </div>
        </div>
      </Field>
      <Field label="Номер ОГЭ" error={fields.ogeTask}>
        <input className="input w-full" type="number" inputMode="numeric" min={1} max={22} value={item.ogeTask ?? ""} onChange={(event) => onChange({ ogeTask: event.target.value ? Number(event.target.value) : undefined })} />
      </Field>
      <Field label="Время на ответ, с" error={fields.timeLimitSec} hint="Пусто — без таймера.">
        <input className="input w-full" type="number" inputMode="numeric" min={1} max={3600} value={item.timeLimitSec ?? ""} onChange={(event) => onChange({ timeLimitSec: event.target.value ? Number(event.target.value) : undefined })} />
      </Field>
      <Field label="Нужна картинка">
        <select className="select w-full" value={item.needsVisual ?? ""} onChange={(event) => onChange({ needsVisual: (event.target.value || undefined) as BankItem["needsVisual"] })}>
          <option value="">Не нужна</option>
          <option value="graph">{visualNeedLabel("graph")}</option>
          <option value="illustration">{visualNeedLabel("illustration")}</option>
        </select>
      </Field>
      <Field label="Узел карты Интенсива" hint="Необязательно.">
        <input className="input w-full" value={item.node} onChange={(event) => onChange({ node: event.target.value })} />
      </Field>
      <ListField label="Навыки" hint="Через запятую." value={item.skillIds} onValue={(skillIds) => onChange({ skillIds })} className="sm:col-span-2" />
      <ListField label="Теги" hint="Через запятую, для поиска." value={item.tags} onValue={(tags) => onChange({ tags })} className="sm:col-span-2" />
      <Field label="Источник">
        <select className="select w-full" value={source.type} onChange={(event) => setSource({ type: event.target.value as BankSource["type"] })}>
          <option value="author">Авторская</option>
          <option value="analog">Аналог</option>
          <option value="fipi">ФИПИ</option>
        </select>
      </Field>
      <Field label="Название источника">
        <input className="input w-full" value={source.title} onChange={(event) => setSource({ title: event.target.value })} />
      </Field>
      {source.type !== "author" && (
        <>
          <Field label="Ссылка на источник">
            <input className="input w-full" type="url" placeholder="https://…" value={source.href ?? ""} onChange={(event) => setSource({ href: event.target.value || undefined })} />
          </Field>
          <Field label="Год" error={fields["source.year"]}>
            <input className="input w-full" type="number" inputMode="numeric" value={source.year ?? ""} onChange={(event) => setSource({ year: event.target.value ? Number(event.target.value) : undefined })} />
          </Field>
        </>
      )}
      <Field label="Типичные ошибки" hint="По одной на строку." className="sm:col-span-2">
        <textarea className="textarea min-h-24 w-full" value={item.typicalErrors.join("\n")} onChange={(event) => onChange({ typicalErrors: event.target.value.split("\n") })} />
      </Field>
      <label className="flex items-center gap-3 sm:col-span-2">
        <input type="checkbox" className="toggle toggle-secondary" checked={item.inVariablePools} onChange={(event) => onChange({ inVariablePools: event.target.checked })} />
        <span>Попадает в случайные тесты и ежедневную пятиминутку</span>
      </label>
    </div>
  );
}
