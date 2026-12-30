import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  INITIAL_TERMINAL_OUTPUT_CURSOR,
  readTerminalOutputUpdate,
  type TerminalOutputCursor,
  type TerminalSessionState,
} from "@t3tools/client-runtime/state/terminal";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import { readTmuxReports, type TmuxWindow } from "./tmux";
import type { handleTmuxSignal } from "./vimMode";

export interface TmuxSession {
  readonly terminalId: string;
  readonly name: string;
  readonly attached: boolean;
  /** False while all that is known comes from replayed history, which can predate a restart. */
  readonly live: boolean;
  readonly signal: string;
  readonly windows: readonly TmuxWindow[];
}

export const useTmuxSessions = create<Readonly<Record<string, TmuxSession>>>()(() => ({}));

type TmuxSignal = Parameters<typeof handleTmuxSignal>[1];
type SignalHandler = (threadKey: string, signal: TmuxSignal) => void;
const signalHandler: { current: SignalHandler | null } = { current: null };
export function onTmuxSignal(handler: SignalHandler): () => void {
  signalHandler.current = handler;
  return () => {
    if (signalHandler.current === handler) signalHandler.current = null;
  };
}

const SIGNALS: Readonly<Record<string, TmuxSignal>> = {
  L: "left",
  R: "right",
  C: "chat",
  // Resize keys in a tmux window with nothing to resize on that axis.
  H: { resize: "left" },
  M: { resize: "right" },
  K: { resize: "up" },
  J: { resize: "down" },
  E: { resize: "reset" },
};
const readers = new Map<string, { cursor: TerminalOutputCursor; rest: string }>();

/** Follows a drawer terminal's output for reports from the tmux script running in it. */
export function observeTmuxOutput(
  threadRef: ScopedThreadRef,
  terminalId: string,
  output: TerminalSessionState["output"],
): void {
  const threadKey = scopedThreadKey(threadRef);
  const readerKey = `${threadKey}\n${terminalId}`;
  const reader = readers.get(readerKey) ?? { cursor: INITIAL_TERMINAL_OUTPUT_CURSOR, rest: "" };
  const update = readTerminalOutputUpdate(output, reader.cursor);
  if (update.type === "none") return;
  const live = update.type === "append";
  const { reports, rest } = readTmuxReports(live ? reader.rest + update.data : update.data);
  readers.set(readerKey, { cursor: update.cursor, rest });
  for (const report of reports) {
    if (report.type === "need") {
      // A new terminal's first output arrives as history, so this one counts even when replayed.
      if (report === reports.at(-1)) signalHandler.current?.(threadKey, "need");
      continue;
    }
    const previous = useTmuxSessions.getState()[threadKey];
    useTmuxSessions.setState({
      [threadKey]: {
        terminalId,
        name: report.session,
        live,
        attached: report.type === "on",
        signal: report.type === "on" ? report.signal : "",
        windows: report.type === "on" ? report.windows : [],
      },
    });
    if (!live || report.type !== "on" || report.signal === previous?.signal) continue;
    const signal = SIGNALS[report.signal.slice(-1)];
    // The first report after attaching repeats an old signal.
    if (signal && previous?.attached) signalHandler.current?.(threadKey, signal);
  }
}
