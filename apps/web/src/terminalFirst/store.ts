import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface TerminalFirstState {
  /** Whether an open terminal fills the thread or shares it with the chat. */
  readonly layout: "full" | "split";
  readonly vim: boolean;
  /** Keys typed so far of an unfinished normal-mode sequence. */
  readonly pendingKeys: readonly string[];
  readonly toggleLayout: () => void;
  readonly toggleVim: () => void;
  readonly setPendingKeys: (keys: readonly string[]) => void;
}

const NO_KEYS: readonly string[] = [];

export const useTerminalFirstStore = create<TerminalFirstState>()(
  persist(
    (set) => ({
      layout: "full",
      vim: true,
      pendingKeys: NO_KEYS,
      toggleLayout: () => set(({ layout }) => ({ layout: layout === "full" ? "split" : "full" })),
      toggleVim: () => set(({ vim }) => ({ vim: !vim, pendingKeys: NO_KEYS })),
      setPendingKeys: (keys) => set({ pendingKeys: keys.length === 0 ? NO_KEYS : keys }),
    }),
    {
      name: "t3code:terminal-first:v1",
      storage: createJSONStorage(() => window.localStorage),
      partialize: ({ layout, vim }) => ({ layout, vim }),
    },
  ),
);
