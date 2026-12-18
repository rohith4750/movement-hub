import { keepPreviousData, useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
import { api, type Paged } from "./api";

/**
 * A long list loaded page by page (the API sends at most 100 rows at a time, so a single request used to cut lists
 * off). The next page loads as the person scrolls near the end (Screen `onEndReached`), the list stays on screen while
 * a new search or filter loads, and pages already seen come back instantly from the cache.
 */
export function pagedListOptions<T>(queryKey: QueryKey, path: string, params: Record<string, unknown>, pageSize = 30) {
  return {
    queryKey,
    queryFn: ({ pageParam }: { pageParam: number }) => api.page<T>(path, { ...params, page: pageParam, limit: pageSize }),
    initialPageParam: 1,
    getNextPageParam: (last: Paged<T>) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
  };
}

export function usePagedList<T extends { id: string }>(queryKey: QueryKey, path: string, params: Record<string, unknown>, opts: { pageSize?: number; enabled?: boolean } = {}) {
  const q = useInfiniteQuery({
    ...pagedListOptions<T>(queryKey, path, params, opts.pageSize),
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
  });
  const pages = q.data ? q.data.pages : [];
  // A row can move between pages while scrolling (a new record pushes the rest down): show it once.
  const seen = new Set<string>();
  const items: T[] = [];
  for (const p of pages) for (const row of p.data) if (!seen.has(row.id)) { seen.add(row.id); items.push(row); }
  const first = pages[0];
  const loadMore = () => {
    if (q.hasNextPage && !q.isFetchingNextPage && !q.isFetching) void q.fetchNextPage();
  };
  return {
    ...q,
    items,
    total: first ? first.meta.total : 0,
    /** Extra values the API sends with the first page (e.g. billing totals). */
    meta: first ? first.meta : null,
    loadMore,
    /** True while a new search/filter is loading and the old rows are still shown. */
    stale: q.isPlaceholderData,
  };
}
