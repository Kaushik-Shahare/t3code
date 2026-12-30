import type { KeybindingCommand } from "@t3tools/contracts/keybindings";

import type { DiffMove } from "./diffNavigator";
import type { ResizeDirection } from "./resize";
import type { SubagentMove } from "./subagentList";
import type { TmuxKey } from "./tmux";

export type VimAction =
  | { readonly type: "command"; readonly command: KeybindingCommand }
  | {
      readonly type: "navigate";
      readonly to:
        | "/pull-requests"
        | "/settings"
        | "/settings/connections"
        | "/settings/worktrees"
        | "/workflows";
    }
  | {
      readonly type: "scroll";
      readonly amount: "line" | "half" | "page" | "end";
      readonly direction: 1 | -1;
    }
  | { readonly type: "focus"; readonly direction: "left" | "down" | "up" | "right" }
  | { readonly type: "insert" }
  | { readonly type: "toggle-layout" }
  /** Open or close the thread sidebar, or move in and out of it, like neo-tree. */
  | { readonly type: "sidebar"; readonly change: "open" | "focus" }
  | { readonly type: "tree"; readonly key: "ArrowLeft" | "ArrowRight" }
  | { readonly type: "window"; readonly index: number }
  | { readonly type: "tmux"; readonly key: TmuxKey }
  /** The next or previous window that is open, from the chat. */
  | { readonly type: "cycle-window"; readonly direction: 1 | -1 }
  /** Another Claude beside this one; in a terminal window, a tmux split. */
  | { readonly type: "split"; readonly key: "split-right" | "split-down" }
  | {
      readonly type: "panel";
      readonly change:
        | "close"
        | "close-tab"
        | "zoom"
        | "next"
        | "previous"
        | "enter"
        | "subagents"
        | "back";
    }
  | { readonly type: "resize"; readonly direction: ResizeDirection }
  | { readonly type: "diff"; readonly move: DiffMove }
  | { readonly type: "subagent"; readonly move: SubagentMove }
  | { readonly type: "normal" }
  /** Leaves the key to the focused field. */
  | { readonly type: "pass" }
  | { readonly type: "hints" };

export interface VimBinding {
  /** Tokens separated by spaces: `<Space> f f`, `g g`, `<C-d>`. */
  readonly keys: string;
  readonly label: string;
  readonly action: VimAction;
}

const command = (keys: string, name: KeybindingCommand, label: string): VimBinding => ({
  keys,
  label,
  action: { type: "command", command: name },
});
const act = (keys: string, label: string, action: VimAction): VimBinding => ({
  keys,
  label,
  action,
});

const window = (key: string, index: number, label: string): VimBinding =>
  act(key, label, { type: "window", index });
const tmux = (key: string, tmuxKey: TmuxKey, label: string): VimBinding =>
  act(key, label, { type: "tmux", key: tmuxKey });

/** tmux's prefix, outside a terminal. In a terminal the keys go to tmux itself. */
const PREFIX_BINDINGS: readonly VimBinding[] = [
  window("<C-a> 1", 1, "Claude"),
  window("<C-a> 2", 2, "Server logs"),
  window("<C-a> 3", 3, "Neovim"),
  window("<C-a> 4", 4, "lazygit"),
  window("<C-a> 5", 5, "lazysql"),
  window("<C-a> 6", 6, "Shell"),
  window("<C-a> 7", 7, "Window 7"),
  window("<C-a> 8", 8, "Window 8"),
  window("<C-a> 9", 9, "Window 9"),
  act("<C-a> n", "Next window", { type: "cycle-window", direction: 1 }),
  act("<C-a> p", "Previous window", { type: "cycle-window", direction: -1 }),
  tmux("<C-a> c", "new-window", "New shell window"),
  act("<C-a> %", "Split: another Claude", { type: "split", key: "split-right" }),
  act("<C-a> |", "Split: another Claude", { type: "split", key: "split-right" }),
  act('<C-a> "', "Split: another Claude", { type: "split", key: "split-down" }),
  act("<C-a> -", "Split: another Claude", { type: "split", key: "split-down" }),
  act("<C-a> x", "Close split or panel tab", { type: "panel", change: "close-tab" }),
  act("<C-a> z", "Zoom panel", { type: "panel", change: "zoom" }),
  act("<C-a> H", "Move divider left", { type: "resize", direction: "left" }),
  act("<C-a> L", "Move divider right", { type: "resize", direction: "right" }),
  act("<C-a> K", "Move divider up", { type: "resize", direction: "up" }),
  act("<C-a> J", "Move divider down", { type: "resize", direction: "down" }),
  act("<C-a> =", "Default sizes", { type: "resize", direction: "reset" }),
  act("<C-a> [", "Normal mode", { type: "normal" }),
  act("<C-a> <C-a>", "Start of line", { type: "pass" }),
];

/** Work while typing in a message box too, like tmux's own keys. */
export const TYPING_BINDINGS: readonly VimBinding[] = [
  ...PREFIX_BINDINGS,
  act("<C-h>", "Focus left", { type: "focus", direction: "left" }),
  act("<C-k>", "Focus up", { type: "focus", direction: "up" }),
  act("<C-l>", "Focus right", { type: "focus", direction: "right" }),
];

/**
 * lazygit's and lazysql's tab keys, for whatever the right panel shows. They win over the keys
 * below, so a bracket never waits for a second one there.
 */
export const TAB_BINDINGS: readonly VimBinding[] = [
  act("]", "Next panel tab", { type: "panel", change: "next" }),
  act("[", "Previous panel tab", { type: "panel", change: "previous" }),
  act("L", "Next panel tab", { type: "panel", change: "next" }),
  act("H", "Previous panel tab", { type: "panel", change: "previous" }),
];

/** Only with the right panel focused. */
export const PANEL_BINDINGS: readonly VimBinding[] = [
  act("q", "Close panel", { type: "panel", change: "close" }),
  ...TAB_BINDINGS,
];

/** Only with a terminal or web page in the panel, whose tab does not take the keyboard itself. */
export const PANEL_PAGE_BINDINGS: readonly VimBinding[] = [
  act("i", "Type in it", { type: "panel", change: "enter" }),
  act("a", "Type in it", { type: "panel", change: "enter" }),
  act("<CR>", "Type in it", { type: "panel", change: "enter" }),
];

const diff = (key: string, label: string, move: DiffMove): VimBinding =>
  act(key, label, { type: "diff", move });

/** Only with a diff focused; vim's own fold and change motions. */
export const DIFF_BINDINGS: readonly VimBinding[] = [
  diff("j", "Line down", { type: "line", direction: 1 }),
  diff("k", "Line up", { type: "line", direction: -1 }),
  act("J", "Scroll down", { type: "scroll", amount: "line", direction: 1 }),
  act("K", "Scroll up", { type: "scroll", amount: "line", direction: -1 }),
  diff("g g", "First file", { type: "end", direction: -1 }),
  diff("G", "Last line", { type: "end", direction: 1 }),
  diff(")", "Next file", { type: "file", direction: 1 }),
  diff("(", "Previous file", { type: "file", direction: -1 }),
  diff("}", "Next change", { type: "change", direction: 1 }),
  diff("{", "Previous change", { type: "change", direction: -1 }),
  diff("o", "Fold or unfold file", { type: "fold", change: "toggle" }),
  diff("<CR>", "Fold or unfold file", { type: "fold", change: "toggle" }),
  diff("z a", "Fold or unfold file", { type: "fold", change: "toggle" }),
  diff("h", "Fold file", { type: "fold", change: "close" }),
  diff("z c", "Fold file", { type: "fold", change: "close" }),
  diff("l", "Unfold file", { type: "fold", change: "open" }),
  diff("z o", "Unfold file", { type: "fold", change: "open" }),
  diff("z M", "Fold all files", { type: "fold-all", collapsed: true }),
  diff("z R", "Unfold all files", { type: "fold-all", collapsed: false }),
  diff("e", "Open this line in Neovim", { type: "open" }),
];

const subagent = (key: string, label: string, move: SubagentMove): VimBinding =>
  act(key, label, { type: "subagent", move });

/** Only with the list of subagents focused. */
export const SUBAGENT_LIST_BINDINGS: readonly VimBinding[] = [
  subagent("j", "Next subagent", "next"),
  subagent("k", "Previous subagent", "previous"),
  act("J", "Scroll down", { type: "scroll", amount: "line", direction: 1 }),
  act("K", "Scroll up", { type: "scroll", amount: "line", direction: -1 }),
  subagent("g g", "First subagent", "first"),
  subagent("G", "Last subagent", "last"),
  subagent("<CR>", "Open subagent", "open"),
  subagent("o", "Open subagent", "open"),
  subagent("l", "Unfold workflow, or open", "unfold"),
  subagent("h", "Fold workflow", "fold"),
];

/** Only with one subagent open in the panel. */
export const SUBAGENT_BINDINGS: readonly VimBinding[] = [
  act("q", "Back to subagents", { type: "panel", change: "back" }),
  act("<BS>", "Back to subagents", { type: "panel", change: "back" }),
];

/** Leader follows AstroNvim's mnemonics where T3 Code has an equivalent. */
export const VIM_BINDINGS: readonly VimBinding[] = [
  ...PREFIX_BINDINGS,
  act("i", "Insert (message box)", { type: "insert" }),
  act("a", "Insert (message box)", { type: "insert" }),
  act("j", "Scroll or move down", { type: "scroll", amount: "line", direction: 1 }),
  act("k", "Scroll or move up", { type: "scroll", amount: "line", direction: -1 }),
  act("h", "Collapse (sidebar)", { type: "tree", key: "ArrowLeft" }),
  act("l", "Expand (sidebar)", { type: "tree", key: "ArrowRight" }),
  act("<C-d>", "Half page down", { type: "scroll", amount: "half", direction: 1 }),
  act("<C-u>", "Half page up", { type: "scroll", amount: "half", direction: -1 }),
  act("<C-f>", "Page down", { type: "scroll", amount: "page", direction: 1 }),
  act("<C-b>", "Page up", { type: "scroll", amount: "page", direction: -1 }),
  act("g g", "Top", { type: "scroll", amount: "end", direction: -1 }),
  act("G", "Bottom", { type: "scroll", amount: "end", direction: 1 }),
  act("<C-h>", "Focus left (threads)", { type: "focus", direction: "left" }),
  act("<C-j>", "Focus down (terminal, message box)", { type: "focus", direction: "down" }),
  act("<C-k>", "Focus up (conversation)", { type: "focus", direction: "up" }),
  act("<C-l>", "Focus right (panel)", { type: "focus", direction: "right" }),
  command("g t", "thread.next", "Next thread"),
  command("g T", "thread.previous", "Previous thread"),
  command("] b", "thread.next", "Next thread"),
  command("[ b", "thread.previous", "Previous thread"),
  command("] ]", "thread.nextTurn", "Next prompt"),
  command("[ [", "thread.previousTurn", "Previous prompt"),
  command("}", "thread.nextTurn", "Next prompt"),
  command("{", "thread.previousTurn", "Previous prompt"),
  tmux("] t", "next-window", "Next tmux window"),
  tmux("[ t", "previous-window", "Previous tmux window"),
  command("<C-o>", "navigation.back", "Back"),
  command("/", "chat.find", "Find in thread"),
  command(":", "commandPalette.toggle", "Command palette"),
  command("u", "thread.undo", "Undo thread action"),
  command("<C-c>", "thread.stop", "Stop the running turn"),

  command("<Space> <Space>", "commandPalette.toggle", "Command palette"),
  act("<Space> e", "Open or close the sidebar", { type: "sidebar", change: "open" }),
  act("<Space> o", "Into or out of the sidebar", { type: "sidebar", change: "focus" }),
  window("<Space> 1", 1, "Claude"),
  window("<Space> 2", 2, "Server logs"),
  window("<Space> 3", 3, "Neovim"),
  window("<Space> 4", 4, "lazygit"),
  window("<Space> 5", 5, "lazysql"),
  window("<Space> 6", 6, "Shell"),
  command("<Space> n", "chat.new", "New thread"),
  command("<Space> c", "rightPanel.close", "Close panel tab"),
  command("<Space> b", "rightPanel.toggle", "Toggle right panel"),
  command("<Space> i", "threadPanel.toggle", "Thread details"),
  command("<Space> p", "preview.toggle", "Browser"),
  act("<Space> v", "Split: another Claude", { type: "split", key: "split-right" }),
  act("<Space> ?", "Show or hide shortcut hints", { type: "hints" }),
  act("<Space> z", "Zoom terminal (full / split)", { type: "toggle-layout" }),
  act("<Space> ,", "Settings", { type: "navigate", to: "/settings" }),

  command("<Space> f f", "filePicker.toggle", "Find files"),
  command("<Space> f w", "projectSearch.toggle", "Find words"),
  command("<Space> f t", "theme.select", "Find themes"),

  window("<Space> g g", 4, "lazygit"),
  command("<Space> g d", "diff.toggle", "Diff"),
  command("<Space> g b", "composer.branch", "Pick branch"),
  command("<Space> g w", "composer.workspace", "Worktree mode"),
  command("<Space> g l", "composer.previousWorktree", "Reuse last worktree"),
  act("<Space> g W", "Manage worktrees", { type: "navigate", to: "/settings/worktrees" }),
  act("<Space> g p", "Pull requests", { type: "navigate", to: "/pull-requests" }),
  command("<Space> g y", "thread.copyReference", "Copy PR or thread link"),
  command("<Space> g n", "pullRequest.copyNumber", "Copy PR number"),

  command("<Space> t f", "terminal.toggle", "Toggle terminal"),
  window("<Space> t l", 4, "lazygit"),
  window("<Space> t s", 5, "lazysql"),
  tmux("<Space> t n", "new-window", "New window"),
  tmux("<Space> t v", "split-right", "Split side by side"),
  tmux("<Space> t h", "split-down", "Split stacked"),

  command("<Space> a m", "modelPicker.toggle", "Model"),
  command("<Space> a e", "composer.effort", "Effort"),
  command("<Space> a p", "composer.mode", "Permissions"),
  command("<Space> a s", "thread.stop", "Stop"),
  act("<Space> a a", "Subagents", { type: "panel", change: "subagents" }),
  command("<Space> a u", "usage.open", "Usage"),
  act("<Space> a w", "Workflows", { type: "navigate", to: "/workflows" }),

  command("<Space> h h", "composer.host", "Pick host"),
  act("<Space> h c", "Connections", { type: "navigate", to: "/settings/connections" }),

  command("<Space> s s", "thread.settle", "Settle thread"),
  command("<Space> s p", "thread.pin", "Pin thread"),
  command("<Space> s o", "thread.popout", "Pop out thread"),
];

export const VIM_GROUP_LABELS: Readonly<Record<string, string>> = {
  "<Space> f": "find",
  "<Space> g": "git, worktrees, PRs",
  "<Space> t": "tmux",
  "<Space> a": "agent",
  "<Space> h": "hosts",
  "<Space> s": "thread",
};

/** The token a keydown stands for, or null for keys the keymap never uses. */
export function vimToken(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey">,
): string | null {
  if (event.altKey || event.metaKey) return null;
  if (event.key === "Enter" && !event.ctrlKey) return "<CR>";
  if (event.key === "Backspace" && !event.ctrlKey) return "<BS>";
  if (event.key.length !== 1) return null;
  if (event.ctrlKey) return `<C-${event.key.toLowerCase()}>`;
  return event.key === " " ? "<Space>" : event.key;
}

export type VimMatch =
  | { readonly type: "match"; readonly binding: VimBinding }
  | { readonly type: "pending" }
  | { readonly type: "none" };

/** With `bindings` from most to least specific, the first that has the keys decides. */
export function matchVimKeys(
  tokens: readonly string[],
  bindings: readonly VimBinding[] = VIM_BINDINGS,
): VimMatch {
  const typed = tokens.join(" ");
  const binding = bindings.find((candidate) => candidate.keys === typed);
  if (binding) return { type: "match", binding };
  return bindings.some((candidate) => candidate.keys.startsWith(`${typed} `))
    ? { type: "pending" }
    : { type: "none" };
}

/** The keys that can follow `tokens`, for the which-key popup. */
export function vimContinuations(
  tokens: readonly string[],
  bindings: readonly VimBinding[] = VIM_BINDINGS,
): ReadonlyArray<{ readonly key: string; readonly label: string; readonly group: boolean }> {
  const prefix = `${tokens.join(" ")} `;
  const found = new Map<string, { key: string; label: string; group: boolean }>();
  for (const { keys, label } of bindings) {
    if (!keys.startsWith(prefix)) continue;
    const [key, ...rest] = keys.slice(prefix.length).split(" ");
    if (key === undefined || found.has(key)) continue;
    const group = rest.length > 0;
    // Aliases share a row.
    const alias = [...found.values()].find((entry) => !group && entry.label === label);
    if (alias) {
      alias.key += ` ${key}`;
      continue;
    }
    found.set(key, { key, group, label: group ? (VIM_GROUP_LABELS[prefix + key] ?? "") : label });
  }
  return [...found.values()];
}
