"use client";

import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Paged } from "./api";

/**
 * A page of a paginated list. While a new page, search or filter loads, the previous rows stay on screen
 * (`isPlaceholderData` is true meanwhile: dim them), and once a page has loaded the next one is fetched
 * in the background, so "Next" is instant.
 */
export function usePagedQuery<T>(
  key: (page: number) => QueryKey,
  fetchPage: (page: number) => Promise<Paged<T>>,
  page: number,
  opts: { enabled?: boolean; refetchInterval?: number } = {},
) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: key(page), queryFn: () => fetchPage(page), placeholderData: keepPreviousData, ...opts });
  const totalPages = q.data && !q.isPlaceholderData ? q.data.meta.totalPages : 0;
  const nextKey = JSON.stringify(key(page + 1));
  useEffect(() => {
    if (opts.enabled === false || page >= totalPages) return;
    void qc.prefetchQuery({ queryKey: key(page + 1), queryFn: () => fetchPage(page + 1) });
    // `key` and `fetchPage` are new functions each render; the serialised next key says when the target changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey, totalPages, opts.enabled, qc]);
  return q;
}

/** Class for a list that is showing the previous result while the new one loads. */
export const staleClass = (stale: boolean) => `transition-opacity duration-150 ${stale ? "opacity-60" : "opacity-100"}`;
