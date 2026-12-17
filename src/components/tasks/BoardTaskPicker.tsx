import { useEffect, useState } from "react";
import { topicTitle, visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import { bankKindTitle } from "../../lib/bank/format.ts";
import { hasBankFilters } from "../../lib/bank/query.ts";
import type { BankItemCard } from "../../lib/bank/types.ts";
import BankFilters from "./BankFilters.tsx";
import { usePublishedBankList } from "./usePublishedBankList.ts";

function taskMeta(item: BankItemCard): string {
  return [
    item.ogeTask ? `№ ${item.ogeTask}` : "",
    ...item.topicIds.slice(0, 2).map(topicTitle),
    bankKindTitle(item.kind),
  ].filter(Boolean).join(" · ");
}

export default function BoardTaskPicker({ base }: { base: string }) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const dialog = document.querySelector<HTMLDialogElement>("[data-tasks-dialog]");
    const openButton = document.querySelector("[data-open-tasks]");
    if (!dialog) return;
    const sync = () => setActive(dialog.open);
    sync();
    dialog.addEventListener("toggle", sync);
    dialog.addEventListener("close", sync);
    const onOpen = () => setActive(true);
    openButton?.addEventListener("click", onOpen);
    return () => {
      dialog.removeEventListener("toggle", sync);
      dialog.removeEventListener("close", sync);
      openButton?.removeEventListener("click", onOpen);
    };
  }, []);

  const bank = usePublishedBankList({ base, enabled: active });

  return (
    <>
      <BankFilters query={bank.query} facets={bank.facets} onChange={bank.patchQuery} onReset={bank.resetQuery} panelId="board-task-filter-panel" />
      {bank.error && <p className="panel-hint">{bank.error}</p>}
      {bank.loading && !bank.items.length && <p className="panel-hint">Подбираем задания…</p>}
      <div className="task-results">
        {bank.items.map((item) => {
          const note = visualNeedLabel(item.needsVisual);
          return (
            <button type="button" key={item.id} data-task-id={item.id} data-task-title={item.title}>
              <span>{taskMeta(item)}</span>
              <strong>{item.title}</strong>
              <small>{item.statement}</small>
              {note ? <small>{note}</small> : null}
            </button>
          );
        })}
        {!bank.loading && !bank.items.length && !bank.error && (
          <p className="panel-hint">{hasBankFilters(bank.query) ? "Ничего не найдено." : "В банке пока нет задач."}</p>
        )}
      </div>
      {bank.hasMore && (
        <button className="btn btn-outline mt-3" type="button" disabled={bank.loading} onClick={() => void bank.loadMore()}>
          {bank.loading ? <span className="loading loading-spinner loading-sm" /> : null} Показать ещё
        </button>
      )}
    </>
  );
}
