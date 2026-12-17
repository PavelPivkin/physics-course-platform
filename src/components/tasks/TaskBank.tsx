import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { visualNeedLabel } from "../../data/catalogTaxonomy.ts";
import { isCreatorRole } from "../../lib/account/roles.ts";
import { bankKindTitle, bankSectionTitle, formatTimeLimit } from "../../lib/bank/format.ts";
import { bankQueryToSearch, emptyBankQuery, hasBankFilters, parseBankQuery } from "../../lib/bank/query.ts";
import { createBankRepository } from "../../lib/bank/repository.ts";
import type { BankFacets, BankItem, BankItemCard, BankQuery } from "../../lib/bank/types.ts";
import { useAccount } from "../gamification/useAccount.ts";
import BankFilters, { BANK_LIST_KINDS } from "./BankFilters.tsx";
import { emptyItem, TaskEditor } from "./TaskEditor.tsx";
import { TaskAnalytics } from "./TaskAnalytics.tsx";
import { TaskPlayer } from "./TaskPlayer.tsx";
import { IconArchive, IconChart, IconDuplicate, IconEllipsis, IconPencil, IconPlus } from "./icons.tsx";
import { closeDropdown, ModalShell, pluralRu } from "./ui.tsx";

type Modal =
  | { kind: "play"; id: string }
  | { kind: "edit"; item: BankItem; creating?: boolean }
  | { kind: "analytics"; id: string; title: string }
  | { kind: "create" };

const KIND_HINT: Record<string, string> = {
  single: "Один верный ответ из списка",
  multi: "Несколько верных ответов",
  number: "Число с допуском и единицей",
  cloze: "Слова на место пропусков",
  match: "Сопоставление пар",
  board: "Развёрнутое решение на доске",
};

const PAGE = 40;

function syncUrl(query: BankQuery, itemId?: string) {
  const search = bankQueryToSearch(query, itemId ? { item: itemId } : {});
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
}

export default function TaskBank({ base }: { base: string }) {
  const { account, state } = useAccount();
  const creator = isCreatorRole(state.me?.realRole ?? state.me?.role);
  const repo = useMemo(() => createBankRepository(account.client, base), [account.client, base]);

  const [query, setQuery] = useState<BankQuery>(() => (typeof window === "undefined" ? emptyBankQuery() : { ...emptyBankQuery(), ...parseBankQuery(new URLSearchParams(window.location.search)) }));
  const queryRef = useRef(query);
  const [items, setItems] = useState<BankItemCard[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const requestId = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [facets, setFacets] = useState<BankFacets | null>(null);
  const [version, setVersion] = useState(0);
  const [modal, setModal] = useState<Modal | null>(null);
  const [playItem, setPlayItem] = useState<BankItem | null>(null);
  const [playMissing, setPlayMissing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirtyRef = useRef(false);

  const queryKey = bankQueryToSearch(query);

  const commit = useCallback((next: BankQuery) => {
    queryRef.current = next;
    setQuery(next);
  }, []);
  const patchQuery = useCallback((patch: Partial<BankQuery>) => commit({ ...queryRef.current, ...patch, cursor: "" }), [commit]);

  const load = useCallback(async (reset: boolean) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const page = await repo.list({ ...queryRef.current, cursor: reset ? "" : cursorRef.current ?? "", limit: PAGE });
      if (id !== requestId.current) return;
      setItems((prev) => (reset ? page.items : [...prev, ...page.items]));
      cursorRef.current = page.nextCursor;
      setHasMore(Boolean(page.nextCursor));
      setTotal(page.total);
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : "Не удалось загрузить банк");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [repo]);

  const reload = useCallback(() => {
    setVersion((value) => value + 1);
  }, []);

  useEffect(() => {
    void load(true);
  }, [load, queryKey, creator, version]);

  useEffect(() => {
    let gone = false;
    repo.facets(queryRef.current).then((value) => { if (!gone) setFacets(value); }).catch(() => { if (!gone) setFacets(null); });
    return () => { gone = true; };
  }, [repo, queryKey, creator, version]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("item");
    if (id) setModal({ kind: "play", id });
  }, []);

  const openId = modal?.kind === "play" ? modal.id : undefined;
  useEffect(() => {
    syncUrl(queryRef.current, openId);
  }, [queryKey, openId]);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (modal) {
      if (!node.open) node.showModal();
    } else if (node.open) {
      node.close();
    }
  }, [modal]);

  useEffect(() => {
    setPlayItem(null);
    setPlayMissing(false);
    if (modal?.kind !== "play") return;
    let gone = false;
    repo.get(modal.id)
      .then((value) => { if (gone) return; setPlayItem(value); setPlayMissing(!value); })
      .catch(() => { if (!gone) setPlayMissing(true); });
    return () => { gone = true; };
  }, [modal?.kind === "play" ? modal.id : "", repo]);

  async function runAction(action: "duplicate" | "archive" | "restore", id: string) {
    const api = account.client;
    if (!api) return;
    closeDropdown();
    try {
      if (action === "duplicate") {
        const result = await api.duplicateBankItem(id);
        reload();
        setModal({ kind: "edit", item: result.item });
      } else if (action === "archive") {
        await api.deleteBankItem(id);
        reload();
      } else {
        await api.restoreBankItem(id);
        reload();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выполнить действие");
    }
  }

  async function openEditor(id: string) {
    closeDropdown();
    try {
      const full = await repo.get(id);
      if (full) setModal({ kind: "edit", item: full });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось открыть задачу");
    }
  }

  /** Закрыть окно; если в редакторе есть несохранённое — спросить. */
  const guardClose = () => !(modal?.kind === "edit" && dirtyRef.current) || window.confirm("Есть несохранённые изменения. Закрыть без сохранения?");
  const close = () => {
    if (!guardClose()) return;
    dirtyRef.current = false;
    setModal(null);
  };
  const summary = loading && !items.length ? "Подбираем задания" : `${total} ${pluralRu(total, ["задача", "задачи", "задач"])}`;
  const playTitle = items.find((card) => card.id === openId)?.title ?? playItem?.title ?? "Задача";

  return (
    <div className="task-bank-app grid gap-4">
      <header className="catalog-intro flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Банк</p>
          <h1>Задачи</h1>
          <p className="mt-2 opacity-70" role="status">{summary}</p>
        </div>
        {creator && (
          <button className="btn btn-primary" type="button" onClick={() => setModal({ kind: "create" })}>
            <IconPlus className="size-5" /> Новая задача
          </button>
        )}
      </header>

      <BankFilters query={query} facets={facets} creator={creator} onChange={patchQuery} onReset={() => commit(emptyBankQuery())} />

      {error && <div className="alert alert-error" role="alert"><span>{error}</span></div>}

      {loading && !items.length && (
        <div className="grid gap-2" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <div key={index} className="skeleton h-24 w-full" />)}</div>
      )}

      {!loading && !items.length && !error && (
        <div className="rounded-box border border-base-content/15 bg-base-200 p-6 text-center">
          <p className="mb-1 text-lg">Ничего не нашлось</p>
          <p className="mb-4 opacity-70">
            {hasBankFilters(query) ? "Попробуйте ослабить фильтры или поискать другими словами." : "В банке пока нет задач."}
          </p>
          {hasBankFilters(query) && (
            <div className="flex flex-wrap justify-center gap-2">
              {query.q?.trim() && <button className="btn btn-outline btn-sm" type="button" onClick={() => patchQuery({ q: "" })}>Убрать поиск</button>}
              <button className="btn btn-primary btn-sm" type="button" onClick={() => commit(emptyBankQuery())}>Сбросить фильтры</button>
            </div>
          )}
        </div>
      )}

      {items.length > 0 && (
        <ul className="list task-list rounded-box border border-base-content/15 bg-base-200">
          {items.map((item) => (
            <TaskRow
              key={item.id}
              item={item}
              creator={creator}
              onOpen={() => setModal({ kind: "play", id: item.id })}
              onEdit={() => void openEditor(item.id)}
              onAnalytics={() => { closeDropdown(); setModal({ kind: "analytics", id: item.id, title: item.title }); }}
              onAction={(action) => void runAction(action, item.id)}
            />
          ))}
        </ul>
      )}

      {hasMore && (
        <div className="flex flex-col items-center gap-2 pb-4">
          <p className="text-sm opacity-60">Показано {items.length} из {total}</p>
          <button className="btn btn-outline" type="button" disabled={loading} onClick={() => void load(false)}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null} Показать ещё
          </button>
        </div>
      )}

      <dialog
        ref={dialog}
        className="modal modal-bottom sm:modal-middle"
        onCancel={(event) => { if (!guardClose()) event.preventDefault(); }}
        onClose={() => { dirtyRef.current = false; setModal(null); }}
      >
        <div className="modal-box flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden p-0 sm:max-h-[90dvh]">
          {modal?.kind === "create" && (
            <ModalShell title="Новая задача" eyebrow="Выберите тип" onClose={close}>
              <div className="grid gap-2 sm:grid-cols-2">
                {BANK_LIST_KINDS.map((kind) => (
                  <button
                    key={kind}
                    className="btn btn-outline h-auto items-start justify-start gap-0 py-3 text-left"
                    type="button"
                    onClick={() => setModal({ kind: "edit", item: emptyItem(kind), creating: true })}
                  >
                    <span className="flex flex-col items-start gap-1">
                      <span>{bankKindTitle(kind)}</span>
                      <span className="text-xs normal-case opacity-60">{KIND_HINT[kind]}</span>
                    </span>
                  </button>
                ))}
              </div>
            </ModalShell>
          )}
          {modal?.kind === "play" && (
            <ModalShell
              eyebrow={playItem ? [bankKindTitle(playItem.kind), playItem.ogeTask ? `№ ${playItem.ogeTask}` : "", playItem.timeLimitSec ? formatTimeLimit(playItem.timeLimitSec) : ""].filter(Boolean).join(" · ") : undefined}
              title={playItem?.title ?? playTitle}
              onClose={close}
            >
              {playItem ? (
                <TaskPlayer key={playItem.id} item={playItem} base={base} onClose={close} />
              ) : playMissing ? (
                <div className="alert" role="alert"><span>Задача не найдена: возможно, её убрали из банка или ссылка устарела.</span></div>
              ) : (
                <div className="flex justify-center py-10"><span className="loading loading-spinner" /></div>
              )}
            </ModalShell>
          )}
          {modal?.kind === "edit" && account.client && (
            <TaskEditor
              key={modal.item.id + (modal.creating ? ":new" : "")}
              item={modal.item}
              creating={modal.creating}
              api={account.client}
              base={base}
              dirtyRef={dirtyRef}
              onClose={close}
              onSaved={reload}
            />
          )}
          {modal?.kind === "analytics" && account.client && (
            <ModalShell eyebrow="Аналитика" title={modal.title} onClose={close}>
              <TaskAnalytics id={modal.id} api={account.client} />
            </ModalShell>
          )}
        </div>
        <form method="dialog" className="modal-backdrop" onSubmit={(event) => { if (!guardClose()) event.preventDefault(); }}><button aria-label="Закрыть окно">закрыть</button></form>
      </dialog>
    </div>
  );
}

function TaskRow({
  item, creator, onOpen, onEdit, onAnalytics, onAction,
}: {
  item: BankItemCard;
  creator: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onAnalytics: () => void;
  onAction: (action: "duplicate" | "archive" | "restore") => void;
}) {
  const note = item.needsVisual ? visualNeedLabel(item.needsVisual) : "";
  return (
    <li className="list-row task-row items-start">
      <div className="list-col-grow grid min-w-0 gap-1.5">
        <h3 className="text-base leading-snug">
          <button className="task-row-title" type="button" onClick={onOpen}>{item.title}</button>
        </h3>
        <p className="line-clamp-2 text-sm opacity-70">{item.statement}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="badge badge-sm badge-outline">{bankKindTitle(item.kind)}</span>
          <span className="badge badge-sm badge-ghost">{bankSectionTitle(item.sectionId)}</span>
          {item.level && <span className="badge badge-sm badge-ghost">ур. {item.level}</span>}
          {item.ogeTask && <span className="badge badge-sm badge-secondary">ОГЭ № {item.ogeTask}</span>}
          {item.timeLimitSec && <span className="badge badge-sm badge-ghost">{formatTimeLimit(item.timeLimitSec)}</span>}
          {note && <span className="badge badge-sm badge-warning badge-outline">{note}</span>}
          {creator && item.status !== "published" && (
            <span className={`badge badge-sm ${item.status === "draft" ? "badge-info badge-outline" : "badge-neutral"}`}>
              {item.status === "draft" ? "черновик" : "архив"}
            </span>
          )}
          <span className="ml-auto font-mono text-xs opacity-50">{item.id}</span>
        </div>
      </div>
      {creator && (
        <div className="dropdown dropdown-end task-row-menu">
          <button className="btn btn-outline btn-square btn-sm" type="button" tabIndex={0} aria-label={`Действия: ${item.title}`}>
            <IconEllipsis className="size-6" />
          </button>
          <ul tabIndex={0} className="dropdown-content menu z-30 w-56 rounded-box border border-base-content/20 bg-base-200 p-2 shadow-lg">
            <li><button type="button" onClick={onEdit}><IconPencil className="size-5" /> Редактировать</button></li>
            <li><button type="button" onClick={onAnalytics}><IconChart className="size-5" /> Аналитика</button></li>
            <li><button type="button" onClick={() => onAction("duplicate")}><IconDuplicate className="size-5" /> Дублировать</button></li>
            {item.status === "archived"
              ? <li><button type="button" onClick={() => onAction("restore")}><IconArchive className="size-5" /> Восстановить</button></li>
              : <li><button type="button" onClick={() => onAction("archive")}><IconArchive className="size-5" /> В архив</button></li>}
          </ul>
        </div>
      )}
    </li>
  );
}
