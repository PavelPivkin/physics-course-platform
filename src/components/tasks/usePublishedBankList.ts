import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bankQueryToSearch, emptyBankQuery } from "../../lib/bank/query.ts";
import { createBankRepository } from "../../lib/bank/repository.ts";
import type { BankFacets, BankItemCard, BankQuery } from "../../lib/bank/types.ts";
import { useAccount } from "../gamification/useAccount.ts";

const PAGE = 40;

export function usePublishedBankList({ base, enabled = true }: { base: string; enabled?: boolean }) {
  const { account } = useAccount();
  const repo = useMemo(() => createBankRepository(account.client, base), [account.client, base]);
  const [query, setQuery] = useState<BankQuery>(() => emptyBankQuery());
  const queryRef = useRef(query);
  const [items, setItems] = useState<BankItemCard[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const requestId = useRef(0);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const [facets, setFacets] = useState<BankFacets | null>(null);
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (enabled) setLoading(true);
  }

  const queryKey = bankQueryToSearch(query);

  const commit = useCallback((next: BankQuery) => {
    queryRef.current = next;
    setQuery(next);
  }, []);
  const patchQuery = useCallback((patch: Partial<BankQuery>) => commit({ ...queryRef.current, ...patch, cursor: "" }), [commit]);
  const resetQuery = useCallback(() => commit(emptyBankQuery()), [commit]);

  const published = (value: BankQuery): BankQuery => ({ ...value, status: "published" });

  const load = useCallback(async (reset: boolean) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const page = await repo.list({ ...published(queryRef.current), cursor: reset ? "" : cursorRef.current ?? "", limit: PAGE });
      if (id !== requestId.current) return;
      setItems((prev) => (reset ? page.items : [...prev, ...page.items]));
      cursorRef.current = page.nextCursor;
      setHasMore(Boolean(page.nextCursor));
      setTotal(page.total);
    } catch (reason) {
      if (id !== requestId.current) return;
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить банк");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    if (!enabled) return;
    void load(true);
  }, [load, queryKey, enabled]);

  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    repo.facets(published(queryRef.current)).then((value) => { if (!gone) setFacets(value); }).catch(() => { if (!gone) setFacets(null); });
    return () => { gone = true; };
  }, [repo, queryKey, enabled]);

  return {
    query,
    patchQuery,
    resetQuery,
    items,
    total,
    hasMore,
    loading,
    error,
    facets,
    loadMore: () => load(false),
    repo,
  };
}
