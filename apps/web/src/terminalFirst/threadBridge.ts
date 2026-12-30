import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import type { TmuxKey } from "./tmux";

/** What keys and buttons can ask of the thread on screen. Set while its status bar is mounted. */
export const terminalFirstThread: {
  current: {
    readonly environmentId: EnvironmentId;
    readonly threadKey: string;
    /** 1 is the chat; the rest are tmux windows, started on first use. */
    readonly openWindow: (index: number) => void;
    readonly openFile: (path: string, line?: number, column?: number) => void;
    readonly pressTmuxKey: (key: TmuxKey) => void;
    /** Returns false when the thread has no open terminal. */
    readonly focusTerminal: () => boolean;
    /** The host has no copy of the tmux script yet. */
    readonly installScript: () => void;
  } | null;
} = { current: null };
