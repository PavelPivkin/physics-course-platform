export interface CatalogFilterTopic {
  id: string;
  title: string;
  sectionId?: string;
}

export interface CatalogFilterState {
  section: string;
  format: string;
  topicIds: string[];
  ogeTask: number | "";
}

export const emptyCatalogFilter = (): CatalogFilterState => ({ section: "", format: "", topicIds: [], ogeTask: "" });

export function matchesCatalogFilter(item: { sectionId: string; topicIds: string[]; formatId?: string; ogeTask?: number }, state: CatalogFilterState): boolean {
  if (state.section && item.sectionId !== state.section) return false;
  if (state.format && item.formatId !== state.format) return false;
  if (state.topicIds.length > 0 && !state.topicIds.some((topicId) => item.topicIds.includes(topicId))) return false;
  if (state.ogeTask !== "" && item.ogeTask !== state.ogeTask) return false;
  return true;
}

export function bindCatalogFilter(
  root: ParentNode,
  options: {
    topics: CatalogFilterTopic[];
    onChange?: (state: CatalogFilterState) => void;
  },
): { getState: () => CatalogFilterState; refresh: () => void } {
  const sectionButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-section]")];
  const formatButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-format]")];
  const ogeButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-oge]")];
  const selectedWrap = root.querySelector<HTMLElement>("[data-topic-selected]");
  const input = root.querySelector<HTMLInputElement>("[data-topic-input]");
  const suggestions = root.querySelector<HTMLElement>("[data-topic-suggestions]");
  const empty = root.querySelector<HTMLElement>("[data-catalog-empty]");
  const state: CatalogFilterState = emptyCatalogFilter();
  let highlight = 0;

  const visibleTopics = () => options.topics.filter((topic) => {
    if (state.topicIds.includes(topic.id)) return false;
    if (state.section && topic.sectionId && topic.sectionId !== state.section) return false;
    const query = input?.value.trim().toLowerCase() ?? "";
    return !query || topic.title.toLowerCase().includes(query);
  });

  const applyItems = () => {
    const nodes = [...root.querySelectorAll<HTMLElement>("[data-catalog-item]")];
    if (nodes.length) {
      let visible = 0;
      for (const item of nodes) {
        const sectionId = item.dataset.section ?? "";
        const formatId = item.dataset.format ?? "";
        const topicIds = (item.dataset.topics ?? "").split("|").filter(Boolean);
        const ogeRaw = item.dataset.oge ?? "";
        const ogeTask = ogeRaw ? Number(ogeRaw) : undefined;
        const show = matchesCatalogFilter({ sectionId, formatId, topicIds, ogeTask }, state);
        item.hidden = !show;
        if (show) visible += 1;
      }
      if (empty) empty.hidden = visible > 0;
    }
    options.onChange?.(state);
  };

  const renderSelected = () => {
    if (!selectedWrap) return;
    selectedWrap.innerHTML = state.topicIds.map((id) => {
      const topic = options.topics.find((item) => item.id === id);
      const title = topic?.title ?? id;
      return `<button type="button" class="topic-chip" data-topic-remove="${id}">${title}<span aria-hidden="true">×</span></button>`;
    }).join("");
  };

  const closeSuggestions = () => {
    if (!suggestions || !input) return;
    suggestions.hidden = true;
    suggestions.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
  };

  const renderSuggestions = () => {
    if (!suggestions || !input) return;
    const list = visibleTopics().slice(0, 8);
    if (!list.length || document.activeElement !== input) {
      closeSuggestions();
      return;
    }
    highlight = Math.min(highlight, list.length - 1);
    suggestions.hidden = false;
    suggestions.innerHTML = list.map((topic, index) => `<button type="button" class="topic-suggestion${index === highlight ? " is-active" : ""}" data-topic-pick="${topic.id}" role="option">${topic.title}</button>`).join("");
    input.setAttribute("aria-expanded", "true");
  };

  const setChipGroup = (buttons: HTMLButtonElement[], key: "section" | "format", value: string) => {
    state[key] = value;
    for (const button of buttons) {
      const active = (button.dataset[key] ?? "") === value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    applyItems();
    renderSuggestions();
  };

  const addTopic = (id: string) => {
    if (!id || state.topicIds.includes(id)) return;
    state.topicIds = [...state.topicIds, id];
    if (input) input.value = "";
    renderSelected();
    applyItems();
    closeSuggestions();
  };

  const removeTopic = (id: string) => {
    state.topicIds = state.topicIds.filter((topicId) => topicId !== id);
    renderSelected();
    applyItems();
  };

  root.querySelector("[data-section-chips]")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-section]");
    if (!button) return;
    setChipGroup(sectionButtons, "section", button.dataset.section ?? "");
  });

  root.querySelector("[data-format-chips]")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-format]");
    if (!button) return;
    setChipGroup(formatButtons, "format", button.dataset.format ?? "");
  });

  root.querySelector("[data-oge-chips]")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-oge]");
    if (!button) return;
    const raw = button.dataset.oge ?? "";
    state.ogeTask = raw === "" ? "" : Number(raw);
    for (const chip of ogeButtons) {
      const active = (chip.dataset.oge ?? "") === raw;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    }
    applyItems();
    renderSuggestions();
  });

  selectedWrap?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-topic-remove]");
    if (button) removeTopic(button.dataset.topicRemove ?? "");
  });

  suggestions?.addEventListener("mousedown", (event) => {
    event.preventDefault();
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-topic-pick]");
    if (button) addTopic(button.dataset.topicPick ?? "");
  });

  input?.addEventListener("input", () => {
    highlight = 0;
    renderSuggestions();
  });
  input?.addEventListener("focus", () => {
    highlight = 0;
    renderSuggestions();
  });
  input?.addEventListener("blur", () => window.setTimeout(closeSuggestions, 120));
  input?.addEventListener("keydown", (event) => {
    const list = visibleTopics().slice(0, 8);
    if (event.key === "ArrowDown" && list.length) {
      event.preventDefault();
      highlight = (highlight + 1) % list.length;
      renderSuggestions();
    } else if (event.key === "ArrowUp" && list.length) {
      event.preventDefault();
      highlight = (highlight - 1 + list.length) % list.length;
      renderSuggestions();
    } else if (event.key === "Enter") {
      const pick = list[highlight];
      if (pick) {
        event.preventDefault();
        addTopic(pick.id);
      }
    } else if (event.key === "Escape") {
      closeSuggestions();
    }
  });

  applyItems();
  return { getState: () => state, refresh: applyItems };
}
