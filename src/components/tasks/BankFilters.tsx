import { useEffect, useId, useMemo, useRef, useState } from "react";
import { catalogFilterTopics } from "../../data/itemCatalog.ts";
import { catalogSections } from "../../data/catalogTaxonomy.ts";
import { OGE_TASK_NUMBERS } from "../../data/ogeExam.ts";
import { bankKindTitle, bankSectionTitle } from "../../lib/bank/format.ts";
import type { BankFacets, BankKind, BankQuery } from "../../lib/bank/types.ts";
import { IconSearch, IconX } from "./icons.tsx";

export const BANK_LIST_KINDS: BankKind[] = ["single", "multi", "number", "cloze", "match", "board"];

function countLabel(title: string, count: number | undefined, facets: BankFacets | null) {
  return facets ? `${title} · ${count ?? 0}` : title;
}

function TopicPicker({
  section,
  topicIds,
  onChange,
}: {
  section: string;
  topicIds: string[];
  onChange: (topicIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [needle, setNeedle] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listId = useId();

  const topics = useMemo(() => {
    const inSection = section ? catalogFilterTopics.filter((topic) => topic.sectionId === section) : catalogFilterTopics;
    const query = needle.trim().toLowerCase();
    return query ? inSection.filter((topic) => topic.title.toLowerCase().includes(query)) : inSection;
  }, [section, needle]);

  const selected = new Set(topicIds);
  const toggle = (id: string) => {
    if (!id) return;
    onChange(selected.has(id) ? topicIds.filter((topicId) => topicId !== id) : [...topicIds, id]);
  };

  useEffect(() => {
    setHighlight((index) => (topics.length ? Math.min(index, topics.length - 1) : 0));
  }, [topics.length]);

  return (
    <div className={`dropdown dropdown-end w-full ${open ? "dropdown-open" : ""}`}>
      <label className="input w-full">
        <input
          type="search"
          className="grow"
          placeholder="Найти тему…"
          autoComplete="off"
          role="combobox"
          aria-label="Темы"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          value={needle}
          onChange={(event) => { setNeedle(event.target.value); setHighlight(0); setOpen(true); }}
          onFocus={() => { setHighlight(0); setOpen(true); }}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && topics.length) {
              event.preventDefault();
              setOpen(true);
              setHighlight((index) => (index + 1) % topics.length);
            } else if (event.key === "ArrowUp" && topics.length) {
              event.preventDefault();
              setOpen(true);
              setHighlight((index) => (index - 1 + topics.length) % topics.length);
            } else if (event.key === "Enter" && topics[highlight]) {
              event.preventDefault();
              toggle(topics[highlight].id);
            } else if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
            }
          }}
        />
        {topicIds.length > 0 && <span className="badge badge-sm badge-outline">{topicIds.length}</span>}
      </label>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          tabIndex={-1}
          className="dropdown-content menu z-30 mt-1 max-h-72 w-full min-w-64 flex-nowrap overflow-y-auto rounded-box border border-base-content/20 bg-base-200 p-2 shadow-lg"
          onMouseDown={(event) => event.preventDefault()}
        >
          {topics.length === 0 && <li className="p-2 text-sm opacity-60">{section ? "В разделе нет тем" : "Тем не найдено"}</li>}
          {topics.map((topic, index) => (
            <li key={topic.id}>
              <label className={`flex items-center gap-2 ${index === highlight ? "bg-base-content/10" : ""}`}>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selected.has(topic.id)}
                  onChange={() => toggle(topic.id)}
                />
                <span className="whitespace-normal">{topic.title}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function BankFilters({
  query, facets, creator = false, onChange, onReset, panelId = "task-filter-panel",
}: {
  query: BankQuery;
  facets: BankFacets | null;
  creator?: boolean;
  onChange: (patch: Partial<BankQuery>) => void;
  onReset: () => void;
  panelId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(query.q ?? "");
  const latestQ = useRef(query.q ?? "");
  latestQ.current = query.q ?? "";

  useEffect(() => { setDraft(query.q ?? ""); }, [query.q]);
  useEffect(() => {
    if (draft === latestQ.current) return;
    const timer = window.setTimeout(() => onChange({ q: draft }), 280);
    return () => window.clearTimeout(timer);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps -- onChange стабилен, нужен только дебаунс по тексту

  const chips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (query.section) chips.push({ key: "section", label: bankSectionTitle(query.section), clear: () => onChange({ section: "", topicIds: [] }) });
  if (query.kind) chips.push({ key: "kind", label: bankKindTitle(query.kind), clear: () => onChange({ kind: "" }) });
  if (query.oge) chips.push({ key: "oge", label: `ОГЭ № ${query.oge}`, clear: () => onChange({ oge: "" }) });
  if (query.level) chips.push({ key: "level", label: `ур. ${query.level}`, clear: () => onChange({ level: "" }) });
  if (query.status) chips.push({ key: "status", label: ({ published: "опубликовано", draft: "черновики", archived: "архив" } as Record<string, string>)[query.status] ?? query.status, clear: () => onChange({ status: "" }) });
  for (const id of query.topicIds ?? []) {
    chips.push({ key: `topic-${id}`, label: catalogFilterTopics.find((topic) => topic.id === id)?.title ?? id, clear: () => onChange({ topicIds: (query.topicIds ?? []).filter((topicId) => topicId !== id) }) });
  }
  const active = chips.length + (query.q?.trim() ? 1 : 0);

  const levelCount = (level: string) => facets?.levels[level];
  const levelDisabled = (level: 1 | 2 | 3) => Boolean(facets) && !(facets?.levels[String(level)]) && query.level !== level;

  return (
    <section className="rounded-box border border-base-content/15 bg-base-200 p-3 sm:p-4" aria-label="Фильтры">
      <div className="flex gap-2">
        <label className="input w-full">
          <IconSearch className="size-5 shrink-0 opacity-60" />
          <input
            type="search"
            className="grow"
            placeholder="Поиск по названию, условию или id"
            aria-label="Поиск"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {draft && (
            <button type="button" className="btn btn-ghost btn-xs btn-circle" aria-label="Очистить поиск" onClick={() => { setDraft(""); onChange({ q: "" }); }}>
              <IconX className="size-4" />
            </button>
          )}
        </label>
        <button
          type="button"
          className="btn btn-outline sm:hidden"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          Фильтры{active ? ` · ${active}` : ""}
        </button>
      </div>

      <div id={panelId} className={`${open ? "grid" : "hidden"} mt-3 gap-3 sm:grid`}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <select className="select w-full" aria-label="Раздел" value={query.section ?? ""} onChange={(event) => onChange({ section: event.target.value, topicIds: [] })}>
            <option value="">Все разделы</option>
            {catalogSections.map((section) => (
              <option key={section.id} value={section.id} disabled={Boolean(facets) && !facets?.sections[section.id] && query.section !== section.id}>
                {countLabel(section.title, facets?.sections[section.id], facets)}
              </option>
            ))}
          </select>
          <select className="select w-full" aria-label="Тип задания" value={query.kind ?? ""} onChange={(event) => onChange({ kind: event.target.value as BankKind | "" })}>
            <option value="">Все типы</option>
            {BANK_LIST_KINDS.map((kind) => (
              <option key={kind} value={kind} disabled={Boolean(facets) && !facets?.kinds[kind] && query.kind !== kind}>
                {countLabel(bankKindTitle(kind), facets?.kinds[kind], facets)}
              </option>
            ))}
          </select>
          <select className="select w-full" aria-label="Номер ОГЭ" value={query.oge ?? ""} onChange={(event) => onChange({ oge: event.target.value ? Number(event.target.value) : "" })}>
            <option value="">Все номера ОГЭ</option>
            {OGE_TASK_NUMBERS.map((n) => (
              <option key={n} value={n} disabled={Boolean(facets) && !facets?.oge[String(n)] && query.oge !== n}>
                {countLabel(`ОГЭ № ${n}`, facets?.oge[String(n)], facets)}
              </option>
            ))}
          </select>
          <TopicPicker
            section={query.section ?? ""}
            topicIds={query.topicIds ?? []}
            onChange={(topicIds) => onChange({ topicIds })}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="join" role="group" aria-label="Уровень">
            {(["", 1, 2, 3] as const).map((level) => {
              const current = (query.level || "") === level;
              return (
                <button
                  key={String(level)}
                  type="button"
                  disabled={level !== "" && levelDisabled(level)}
                  aria-pressed={current}
                  className={`btn btn-sm join-item ${current ? "btn-primary" : "btn-outline"}`}
                  onClick={() => onChange({ level })}
                >
                  {level ? `ур. ${level}${facets ? ` · ${levelCount(String(level)) ?? 0}` : ""}` : "Все уровни"}
                </button>
              );
            })}
          </div>
          {creator && (
            <>
              <select className="select select-sm w-auto" aria-label="Статус" value={query.status ?? ""} onChange={(event) => onChange({ status: event.target.value as BankQuery["status"] })}>
                <option value="">Опубликованные и черновики</option>
                <option value="published">Только опубликованные</option>
                <option value="draft">Только черновики</option>
                <option value="archived">Архив</option>
              </select>
              <select className="select select-sm w-auto" aria-label="Порядок" value={query.sort ?? ""} onChange={(event) => onChange({ sort: event.target.value as BankQuery["sort"] })}>
                <option value="">По каталогу</option>
                <option value="recent">Недавно изменённые</option>
              </select>
            </>
          )}
        </div>

        {active > 0 && (
          <div className="flex flex-wrap items-center gap-2" aria-label="Выбранные фильтры">
            {query.q?.trim() && (
              <button type="button" className="badge badge-outline gap-1" onClick={() => onChange({ q: "" })} aria-label={`Убрать поиск «${query.q.trim()}»`}>
                «{query.q.trim()}» <IconX className="size-3" />
              </button>
            )}
            {chips.map((chip) => (
              <button key={chip.key} type="button" className="badge badge-outline gap-1" onClick={chip.clear} aria-label={`Убрать фильтр: ${chip.label}`}>
                {chip.label} <IconX className="size-3" />
              </button>
            ))}
            <button className="btn btn-ghost btn-xs" type="button" onClick={onReset}>Сбросить всё</button>
          </div>
        )}
      </div>
    </section>
  );
}
