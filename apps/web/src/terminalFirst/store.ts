import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { vimContinuations } from "./vimKeymap";

interface TerminalFirstState {
  /** Whether an open terminal fills the thread or shares it with the chat. */
  readonly layout: "full" | "split";
  readonly vim: boolean;
  /** The line of shortcuts on the bottom edge of each section. */
  readonly hints: boolean;
  /** Keys typed so far of an unfinished normal-mode sequence. */
  readonly pendingKeys: readonly string[];
  /** What can follow them, for the popup. */
  readonly continuations: ReturnType<typeof vimContinuations>;
  /** Heights of stacked Claudes by panel tab, once resized. Only their ratio matters. */
  readonly splitHeights: Readonly<Record<string, number>>;
  readonly toggleLayout: () => void;
  readonly toggleVim: () => void;
  readonly toggleHints: () => void;
  readonly setPendingKeys: (
    keys: readonly string[],
    continuations?: TerminalFirstState["continuations"],
  ) => void;
}

const NO_KEYS: readonly string[] = [];
const NO_CONTINUATIONS: TerminalFirstState["continuations"] = [];

export const useTerminalFirstStore = create<TerminalFirstState>()(
  persist(
    (set) => ({
      layout: "full",
      vim: true,
      hints: true,
      pendingKeys: NO_KEYS,
      continuations: NO_CONTINUATIONS,
      splitHeights: {},
      toggleLayout: () => set(({ layout }) => ({ layout: layout === "full" ? "split" : "full" })),
      toggleVim: () => set(({ vim }) => ({ vim: !vim, pendingKeys: NO_KEYS })),
      toggleHints: () => set(({ hints }) => ({ hints: !hints })),
      setPendingKeys: (keys, continuations = NO_CONTINUATIONS) =>
        set({ pendingKeys: keys.length === 0 ? NO_KEYS : keys, continuations }),
    }),
    {
      name: "t3code:terminal-first:v1",
      storage: createJSONStorage(() => window.localStorage),
      partialize: ({ layout, vim, hints }) => ({ layout, vim, hints }),
    },
  ),
);
