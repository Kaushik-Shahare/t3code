import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { TmuxKey } from "./tmux";

/** What keys and buttons can ask of the thread on screen. Set while its status bar is mounted. */
export const terminalFirstThread: {
  current: {
    readonly environmentId: EnvironmentId;
    readonly threadKey: string;
    readonly threadRef: ScopedThreadRef;
    /** 1 is the chat; the rest are tmux windows, started on first use. */
    readonly openWindow: (index: number) => void;
    /** From the chat, to the first or last tmux window that is open. */
    readonly cycleWindow: (direction: 1 | -1) => void;
    /** Starts another Claude in this checkout, in a pane beside this one. */
    readonly splitClaude: () => void;
    readonly openFile: (path: string, line?: number, column?: number) => void;
    readonly pressTmuxKey: (key: TmuxKey) => void;
    /** Returns false when the thread has no open terminal. */
    readonly focusTerminal: () => boolean;
    /** The host has no copy of the tmux script yet. */
    readonly installScript: () => void;
  } | null;
} = { current: null };
