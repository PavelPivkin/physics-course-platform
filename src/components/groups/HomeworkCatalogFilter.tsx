import { useMemo, useState } from "react";
import { OGE_TASK_NUMBERS } from "../../data/ogeExam.ts";
import type { CatalogFilterState, CatalogFilterTopic } from "../../lib/catalog/filter.ts";

interface Chip {
  id: string;
  title: string;
}

/** Тот же фильтр, что у банка: раздел, тип, темы. Логика совпадает с `matchesCatalogFilter`. */
export default function HomeworkCatalogFilter({
  sections,
  formats,
  topics,
  state,
  onChange,
}: {
  sections: Chip[];
  formats: Chip[];
  topics: CatalogFilterTopic[];
  state: CatalogFilterState;
  onChange: (next: CatalogFilterState) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const visibleTopics = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return topics.filter((topic) => {
      if (state.topicIds.includes(topic.id)) return false;
      if (state.section && topic.sectionId && topic.sectionId !== state.section) return false;
      return !needle || topic.title.toLowerCase().includes(needle);
    }).slice(0, 8);
  }, [topics, state.topicIds, state.section, query]);

  const setChip = (key: "section" | "format", value: string) => {
    onChange({ ...state, [key]: value });
  };

  const addTopic = (id: string) => {
    if (!id || state.topicIds.includes(id)) return;
    onChange({ ...state, topicIds: [...state.topicIds, id] });
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="catalog-filter homework-filter" aria-label="Фильтр по разделу, типу, номеру ОГЭ и темам">
      <div className="tag-filter" role="group" aria-label="Раздел">
        <button type="button" className={`tag-chip${!state.section ? " is-active" : ""}`} aria-pressed={!state.section} onClick={() => onChange({ ...state, section: "" })}>Все</button>
        {sections.map((section) => (
          <button key={section.id} type="button" className={`tag-chip${state.section === section.id ? " is-active" : ""}`} aria-pressed={state.section === section.id} onClick={() => setChip("section", section.id)}>{section.title}</button>
        ))}
      </div>
      <div className="tag-filter" role="group" aria-label="Тип задания">
        <button type="button" className={`tag-chip${!state.format ? " is-active" : ""}`} aria-pressed={!state.format} onClick={() => onChange({ ...state, format: "" })}>Все типы</button>
        {formats.map((format) => (
          <button key={format.id} type="button" className={`tag-chip${state.format === format.id ? " is-active" : ""}`} aria-pressed={state.format === format.id} onClick={() => setChip("format", format.id)}>{format.title}</button>
        ))}
      </div>
      <div className="tag-filter" role="group" aria-label="Номер задания ОГЭ">
        <button type="button" className={`tag-chip${state.ogeTask === "" ? " is-active" : ""}`} aria-pressed={state.ogeTask === ""} onClick={() => onChange({ ...state, ogeTask: "" })}>Все номера</button>
        {OGE_TASK_NUMBERS.map((task) => (
          <button key={task} type="button" className={`tag-chip${state.ogeTask === task ? " is-active" : ""}`} aria-pressed={state.ogeTask === task} onClick={() => onChange({ ...state, ogeTask: task })}>№ {task}</button>
        ))}
      </div>
      <div className="topic-picker">
        <div className="topic-selected">
          {state.topicIds.map((id) => {
            const topic = topics.find((item) => item.id === id);
            return (
              <button key={id} type="button" className="topic-chip" onClick={() => onChange({ ...state, topicIds: state.topicIds.filter((topicId) => topicId !== id) })}>
                {topic?.title ?? id}<span aria-hidden="true">×</span>
              </button>
            );
          })}
        </div>
        <div className="topic-combobox">
          <input
            className="topic-input"
            type="search"
            placeholder="Найти тему…"
            autoComplete="off"
            value={query}
            aria-expanded={open && visibleTopics.length > 0}
            aria-label="Темы"
            onChange={(event) => { setQuery(event.target.value); setHighlight(0); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && visibleTopics.length) {
                event.preventDefault();
                setHighlight((index) => (index + 1) % visibleTopics.length);
              } else if (event.key === "ArrowUp" && visibleTopics.length) {
                event.preventDefault();
                setHighlight((index) => (index - 1 + visibleTopics.length) % visibleTopics.length);
              } else if (event.key === "Enter" && visibleTopics[highlight]) {
                event.preventDefault();
                addTopic(visibleTopics[highlight].id);
              } else if (event.key === "Escape") setOpen(false);
            }}
          />
          {open && visibleTopics.length > 0 && (
            <div className="topic-suggestions" role="listbox">
              {visibleTopics.map((topic, index) => (
                <button
                  key={topic.id}
                  type="button"
                  className={`topic-suggestion${index === highlight ? " is-active" : ""}`}
                  role="option"
                  onMouseDown={(event) => { event.preventDefault(); addTopic(topic.id); }}
                >
                  {topic.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
