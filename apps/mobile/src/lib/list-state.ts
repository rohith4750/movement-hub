import { create } from "zustand";

/**
 * What each list screen was showing — search text, filter chips, chosen physio — so opening a row and coming back
 * (or switching tabs) brings the list back exactly as it was. Memory only: cleared on sign-out, never saved to the
 * phone (patient searches are patient data).
 */
type ListValues = Record<string, string>;

interface ListState {
  lists: Record<string, ListValues>;
  set: (list: string, key: string, value: string) => void;
}

export const useListStore = create<ListState>((set) => ({
  lists: {},
  set: (list, key, value) => set((s) => ({ lists: { ...s.lists, [list]: { ...s.lists[list], [key]: value } } })),
}));

/** Like useState for one value of one list screen, but remembered while the app is signed in. */
export function useListValue<T extends string>(list: string, key: string, initial: T): [T, (v: T) => void] {
  const stored = useListStore((s) => (s.lists[list] ? s.lists[list][key] : undefined));
  const put = useListStore((s) => s.set);
  return [(stored ?? initial) as T, (v: T) => put(list, key, v)];
}
