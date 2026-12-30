import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useEffectEvent, useRef } from "react";

import { useThreadTerminalActions } from "../components/terminal/useThreadTerminalActions";
import { focusActiveDrawerTerminal } from "../lib/terminalFocus";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { terminalEnvironment } from "../state/terminal";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { useAtomCommand } from "../state/use-atom-command";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { terminalFirstThread } from "./threadBridge";
import {
  tmuxAttachInput,
  type TmuxKey,
  tmuxKeyInput,
  type TmuxRequest,
  tmuxRequestTerminal,
  tmuxSessionName,
  tmuxWindowInput,
} from "./tmux";
import { type TmuxSession, useTmuxSessions } from "./tmuxSessions";

/** Requests run beside the thread's terminals, in a thread the server does not know. */
const REQUEST_THREAD_ID = "t3-workspace";

/** One thread's numbered windows: the chat is 1, and tmux in the drawer terminal holds the rest. */
export function useTmuxWorkspace(input: {
  readonly threadRef: ScopedThreadRef;
  readonly projectTitle: string | null;
  readonly projectRoot: string | null;
  readonly worktreePath: string | null;
  readonly serverCommands: readonly string[];
  readonly onToggleTerminal: () => void;
  readonly onSplitClaude: () => void;
}) {
  const { threadRef } = input;
  const actions = useThreadTerminalActions(threadRef);
  const openTerminal = useAtomCommand(terminalEnvironment.open, "terminal open");
  const writeTerminal = useAtomCommand(terminalEnvironment.write, "terminal write");
  const threadKey = scopedThreadKey(threadRef);
  const tmux = useTmuxSessions((state) => state[threadKey]);
  const { terminalOpen, activeTerminalId } = useTerminalUiStateStore((state) =>
    selectThreadTerminalUiState(state.terminalUiStateByThreadKey, threadRef),
  );
  const running = useKnownTerminalSessions({
    environmentId: threadRef.environmentId,
    threadId: threadRef.threadId,
  })?.find((session) => session.target.terminalId === activeTerminalId)?.state.hasRunningSubprocess;
  // History replayed after a server restart still says "attached", but the shell is new and idle.
  const attached = tmux?.attached === true && (tmux.live || running !== false);
  const session = input.projectTitle
    ? tmuxSessionName({
        projectTitle: input.projectTitle,
        threadId: threadRef.threadId,
        worktreePath: input.worktreePath,
      })
    : null;
  const cwd = input.worktreePath ?? input.projectRoot;
  const wantedWindow = useRef<number | null>(null);

  const write = (data: string) => {
    if (activeTerminalId) void actions.writeToTerminal(activeTerminalId, data, () => {});
  };

  const runOnHost = async (request: TmuxRequest) => {
    if (!session || !cwd || !actions.canWrite()) return;
    // The variables T3 Code gives its own terminals, for scripts that read them.
    const checkoutEnv = {
      T3CODE_PROJECT_ROOT: input.projectRoot ?? cwd,
      ...(input.worktreePath ? { T3CODE_WORKTREE_PATH: input.worktreePath } : {}),
    };
    const terminal = tmuxRequestTerminal(session, request);
    const target = { threadId: REQUEST_THREAD_ID, terminalId: `run-${request.verb}` };
    const { environmentId } = threadRef;
    const opened = await openTerminal({
      environmentId,
      input: { ...target, cwd, env: { ...terminal.env, ...checkoutEnv } },
    });
    if (opened._tag === "Success")
      await writeTerminal({ environmentId, input: { ...target, data: terminal.input } });
  };

  /** Shows the drawer terminal and makes sure tmux is, or soon will be, running in it. */
  const showTerminal = () => {
    if (terminalOpen) focusActiveDrawerTerminal(threadRef);
    else input.onToggleTerminal();
    // A new terminal attaches by itself, and one that is busy without tmux is left alone.
    if (!activeTerminalId || attached || running === true || !session) return;
    write(tmuxAttachInput(session));
  };

  const openWindow = (index: number) => {
    if (index === 1) {
      if (terminalOpen) input.onToggleTerminal();
      else requestWorkspaceFocus({ area: "composer" });
      return;
    }
    if (!actions.canWrite()) return;
    showTerminal();
    if (attached && session && tmux.name !== session) {
      void runOnHost({ verb: "switch", from: tmux.name, index });
    } else if (index === 2 && !(attached && tmux?.windows.some((window) => window.index === 2))) {
      void runOnHost({ verb: "logs", commands: input.serverCommands });
    } else if (attached) write(tmuxWindowInput(index));
    else if (activeTerminalId && running === true) void runOnHost({ verb: "win", index });
    else wantedWindow.current = index;
  };

  const showWindow = useEffectEvent(openWindow);
  const cycleWindow = useEffectEvent((direction: 1 | -1) => {
    openWindow((attached ? tmux.windows : []).at(direction === 1 ? 0 : -1)?.index ?? 6);
  });
  const splitClaude = useEffectEvent(input.onSplitClaude);
  const openFile = useEffectEvent((path: string, line?: number, column?: number) => {
    if (attached && session && tmux.name !== session) openWindow(3);
    else showTerminal();
    void runOnHost({ verb: "open", path, line, column });
  });
  const pressTmuxKey = useEffectEvent((key: TmuxKey) => {
    showTerminal();
    if (attached) write(tmuxKeyInput(key));
  });
  const focusTerminal = useEffectEvent(() => {
    if (!terminalOpen || !activeTerminalId) return false;
    focusActiveDrawerTerminal(threadRef);
    return true;
  });
  const installScript = useEffectEvent(() => void runOnHost({ verb: "install" }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets window-level keys and buttons reach the thread on screen
  useEffect(() => {
    const thread: NonNullable<typeof terminalFirstThread.current> = {
      environmentId: threadRef.environmentId,
      threadKey,
      threadRef: scopeThreadRef(threadRef.environmentId, threadRef.threadId),
      openWindow: (index) => showWindow(index),
      cycleWindow: (direction) => cycleWindow(direction),
      splitClaude: () => splitClaude(),
      openFile: (path, line, column) => openFile(path, line, column),
      pressTmuxKey: (key) => pressTmuxKey(key),
      focusTerminal: () => focusTerminal(),
      installScript: () => installScript(),
    };
    terminalFirstThread.current = thread;
    return () => {
      if (terminalFirstThread.current === thread) terminalFirstThread.current = null;
    };
  }, [threadRef.environmentId, threadRef.threadId, threadKey]);

  const openWanted = useEffectEvent((session: TmuxSession | undefined) => {
    if (!session?.attached || wantedWindow.current === null) return;
    const index = wantedWindow.current;
    wantedWindow.current = null;
    write(tmuxWindowInput(index));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tmux takes window keys only once it has attached
  useEffect(() => openWanted(tmux), [tmux]);

  return {
    windows: attached ? tmux.windows : [],
    activeWindow: terminalOpen ? (tmux?.windows.find((window) => window.active)?.index ?? 6) : 1,
    openWindow,
  };
}
