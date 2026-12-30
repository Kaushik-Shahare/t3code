import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectScript } from "@t3tools/contracts/project";
import { useGT, useMessages } from "gt-react";
import { GitBranchIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import type { ThreadDetailsUsageInput } from "../components/chat/ThreadDetailsUsage";
import { resolveThreadStatusPill } from "../components/Sidebar.logic";
import { toastManager } from "../components/ui/toast";
import { usePortalContainer } from "../components/ui/portal-container";
import { cn } from "../lib/utils";
import { useEnvironmentLabel } from "../state/environments";
import { ClaudeUsage } from "./ClaudeUsage";
import { PanelHints } from "./PanelHints";
import { useTerminalFirstStore } from "./store";
import { serverCommands } from "./tmux";
import { useTmuxWorkspace } from "./useTmuxWorkspace";
import { focusActiveSplit, readVimMode } from "./vimMode";

const WINDOW_NAMES = ["claude", "logs", "nvim", "lazygit", "lazysql", "shell"] as const;
const SHELLS = new Set(["zsh", "bash", "fish", "sh"]);
const MODE_LABELS = { normal: "NORMAL", insert: "INSERT", terminal: "TERM" } as const;

type Dot = "running" | "idle" | "attention" | "failed" | null;

function subscribeToFocus(listener: () => void): () => void {
  window.addEventListener("focusin", listener);
  window.addEventListener("focusout", listener);
  return () => {
    window.removeEventListener("focusin", listener);
    window.removeEventListener("focusout", listener);
  };
}

function WhichKey() {
  const continuations = useTerminalFirstStore((state) => state.continuations);
  if (continuations.length === 0) return null;
  return (
    <div data-tf-which-key>
      {continuations.map(({ key, label, group }) => (
        <div key={key} className="flex h-6 min-w-0 items-center gap-2">
          <kbd className="w-14 shrink-0 text-right text-(--tf-cyan)">{key}</kbd>
          <span aria-hidden className="text-(--tf-faint)">
            →
          </span>
          <span className={cn("truncate", group && "text-(--primary)")}>
            {group ? `+${label}` : label}
          </span>
        </div>
      ))}
    </div>
  );
}

function WindowTab(props: {
  readonly index: number;
  readonly name: string;
  readonly dot: Dot;
  readonly active: boolean;
  readonly onOpen: (index: number) => void;
}) {
  return (
    <button
      type="button"
      data-tf-window={props.index}
      data-started={props.dot !== null}
      aria-pressed={props.active}
      onClick={() => props.onOpen(props.index)}
    >
      <span>{props.index}</span>
      <span data-tf-name>{props.name}</span>
      {props.dot && <span aria-hidden data-tf-dot={props.dot} />}
    </button>
  );
}

/** The bar under the app: mode, the thread's numbered windows, and where they run. */
export function TerminalFirstStatusLine(props: {
  readonly threadRef: ScopedThreadRef;
  readonly shell: EnvironmentThreadShell | null;
  readonly project: { readonly title: string; readonly workspaceRoot: string } | null;
  readonly scripts: readonly ProjectScript[];
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly onToggleTerminal: () => void;
  /** Resolves false when no side chat started. */
  readonly onSplitClaude: () => Promise<boolean>;
  readonly splitDisabledReason: string | null;
  readonly usage: ThreadDetailsUsageInput;
}) {
  const { threadRef, shell, project, branch, worktreePath } = props;
  const gt = useGT();
  const m = useMessages();
  const container = usePortalContainer();
  const mode = useSyncExternalStore(subscribeToFocus, () => readVimMode());
  const { vim, pendingKeys, toggleVim } = useTerminalFirstStore();
  const hostLabel = useEnvironmentLabel(threadRef.environmentId);
  const { windows, activeWindow, openWindow } = useTmuxWorkspace({
    threadRef,
    projectTitle: project?.title ?? null,
    projectRoot: project?.workspaceRoot ?? null,
    worktreePath,
    serverCommands: serverCommands(props.scripts),
    onToggleTerminal: props.onToggleTerminal,
    onSplitClaude: () => {
      if (props.splitDisabledReason !== null) {
        toastManager.add({ type: "info", title: props.splitDisabledReason });
        return;
      }
      void props.onSplitClaude().then((opened) => {
        if (opened) focusActiveSplit(threadRef);
      });
    },
  });

  const status = shell ? resolveThreadStatusPill({ thread: shell }) : null;
  const chatDot: Dot = !status
    ? "idle"
    : status.pulse
      ? "running"
      : status.colorClass.includes("-red-")
        ? "failed"
        : "attention";
  const windowDot = (index: number): Dot => {
    const window = windows.find((candidate) => candidate.index === index);
    if (!window) return null;
    return SHELLS.has(window.command) ? "idle" : "running";
  };

  const bar = createPortal(
    <div data-tf-status-line>
      <WhichKey />
      <button
        type="button"
        data-tf-mode={vim ? mode : "off"}
        aria-label={gt`Vim navigation: ${{ mode: vim ? mode : "off" }}`}
        onClick={toggleVim}
      >
        {vim ? MODE_LABELS[mode] : gt`VIM OFF`}
      </button>
      <nav aria-label={gt`Windows`} className="flex min-w-0 overflow-hidden">
        {WINDOW_NAMES.map((name, position) => {
          const index = position + 1;
          return (
            <WindowTab
              key={name}
              index={index}
              name={name}
              dot={index === 1 ? chatDot : windowDot(index)}
              active={activeWindow === index}
              onOpen={openWindow}
            />
          );
        })}
        {windows
          .filter(({ index }) => index > WINDOW_NAMES.length)
          .map(({ index, name }) => (
            <WindowTab
              key={index}
              index={index}
              name={name}
              dot={windowDot(index)}
              active={activeWindow === index}
              onOpen={openWindow}
            />
          ))}
      </nav>
      <div className="ml-auto flex min-w-0 shrink items-center gap-4 px-3">
        <span className="text-(--tf-cyan)">{pendingKeys.join("")}</span>
        {status && <span className="shrink-0 text-(--warning)">{m(status.label)}</span>}
        {activeWindow === 1 && (
          <ClaudeUsage
            environmentId={threadRef.environmentId}
            cwd={worktreePath ?? project?.workspaceRoot ?? null}
            usage={props.usage}
          />
        )}
        {branch && (
          <span className="flex min-w-0 items-center gap-1 text-foreground">
            <GitBranchIcon className="size-3 shrink-0" />
            <span className="truncate">{branch}</span>
          </span>
        )}
        {worktreePath && <span className="shrink-0">{gt`worktree`}</span>}
        <span data-tf-host className="shrink-0">
          {hostLabel}
        </span>
      </div>
    </div>,
    container ?? document.body,
  );
  return (
    <>
      <PanelHints of={activeWindow === 1 ? "chat" : "terminal"} />
      {bar}
    </>
  );
}
