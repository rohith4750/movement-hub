"use client";

import { create } from "zustand";

/**
 * What each list page was showing (search, filters, page, tab), kept in memory only, so opening a record and coming
 * back shows the list exactly as it was. Never saved to disk; cleared on sign-out (see components/providers.tsx).
 */
type ListValues = Record<string, unknown>;

interface ListState {
  lists: Record<string, ListValues>;
  patch: (list: string, values: ListValues) => void;
  reset: () => void;
}

export const useListStore = create<ListState>()((set) => ({
  lists: {},
  patch: (list, values) => set((s) => ({ lists: { ...s.lists, [list]: { ...s.lists[list], ...values } } })),
  reset: () => set({ lists: {} }),
}));

/**
 * One remembered value of a list page, used like useState: `const [page, setPage] = useListState("patients", "page", 1)`.
 * The setter takes a plain value (no updater function), which is all list filters need.
 */
export function useListState<T>(list: string, key: string, initial: T): [T, (v: T) => void] {
  const stored = useListStore((s) => (s.lists[list] && key in s.lists[list] ? (s.lists[list][key] as T) : undefined));
  const patch = useListStore((s) => s.patch);
  return [stored === undefined ? initial : stored, (v: T) => patch(list, { [key]: v })];
}
