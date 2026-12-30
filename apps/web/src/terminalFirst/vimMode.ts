import { isCommandPaletteOpen } from "../commandPaletteBus";
import {
  ESCAPE_LAYER_SELECTOR,
  TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR,
} from "../components/chat/composerFocusRedirect";
import { isEditableFocused } from "../lib/editableFocus";
import { FILE_PREVIEW_DIALOG_ID } from "../lib/previewFocus";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import type { AppRouter } from "../router";
import { isInsideKeybindingCapture } from "../shortcuts/dispatcher";
import { forcedCommandFor, runAppCommand } from "./forcedCommand";
import { useTerminalFirstStore } from "./store";
import { terminalFirstThread } from "./threadBridge";
import { matchVimKeys, type VimAction, vimToken } from "./vimKeymap";

export type VimMode = "normal" | "insert" | "terminal";

/** Mode follows focus, so it can never disagree with where typing goes. */
export function readVimMode(element: Element | null = document.activeElement): VimMode {
  const owner = element?.closest("[data-terminal-owner]");
  // Focus on the drawer itself, or one of its buttons, does not reach the shell.
  if (owner && element !== owner && !element?.closest("button")) return "terminal";
  return isEditableFocused(element) ? "insert" : "normal";
}

/** Whether an open terminal covers the chat, which hides the message box and conversation. */
function terminalCoversChat(): boolean {
  return (
    useTerminalFirstStore.getState().layout === "full" &&
    document.querySelector('[data-tf-drawer="open"]') !== null
  );
}

function consume(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function enterNormalMode(): void {
  const active = document.activeElement;
  const terminalArea = active
    ?.closest("[data-terminal-owner]")
    ?.closest<HTMLElement>("[data-workspace-area]");
  if (terminalArea) {
    terminalArea.focus({ preventScroll: true });
    return;
  }
  // Straight to the conversation: focus that rests nowhere for a frame is sent back to the message
  // box, and the next key would still be typed there.
  const conversation = terminalCoversChat()
    ? null
    : document.querySelector<HTMLElement>('[data-workspace-area="conversation"]');
  const target =
    conversation?.querySelector<HTMLElement>("[data-workspace-focus-default]") ?? conversation;
  target?.focus({ preventScroll: true });
  if (document.activeElement === active && active instanceof HTMLElement) active.blur();
}

function toggleTerminalFocus(): void {
  if (readVimMode() === "terminal") enterNormalMode();
  else if (!terminalFirstThread.current?.focusTerminal()) runAppCommand("terminal.toggle");
}

/** The element j/k and friends scroll: the focused area's, or the conversation's. */
function scrollTarget(area: Element | null): HTMLElement | null {
  const root =
    area?.getAttribute("data-workspace-area") === "panel"
      ? area
      : (document.querySelector("[data-app-modal]") ??
        document.querySelector("[data-thread-find-key]"));
  if (!root) return null;
  const scrolls = (element: HTMLElement) => {
    if (element.scrollHeight <= element.clientHeight + 1) return false;
    const { overflowY } = getComputedStyle(element);
    return overflowY === "auto" || overflowY === "scroll";
  };
  let best: HTMLElement | null = null;
  for (const element of [root, ...root.querySelectorAll("*")]) {
    if (!(element instanceof HTMLElement) || !scrolls(element)) continue;
    // Code blocks and tables scroll too; the page is the tallest one on screen.
    if (!best || element.clientHeight > best.clientHeight) best = element;
  }
  return best;
}

const ARROW = { 1: "ArrowDown", [-1]: "ArrowUp" } as const;

function pressKey(target: Element, key: string): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, view: window }),
  );
}

function scroll({ amount, direction }: Extract<VimAction, { type: "scroll" }>): void {
  const active = document.activeElement;
  const area = active?.closest("[data-workspace-area]") ?? null;
  // The sidebar already moves between rows with the arrows.
  if (active && area?.getAttribute("data-workspace-area") === "sidebar" && amount === "line") {
    pressKey(active, ARROW[direction]);
    return;
  }
  if (terminalCoversChat() && area?.getAttribute("data-workspace-area") !== "panel") return;
  const target = scrollTarget(area);
  if (!target) return;
  // The timeline stops or resumes following a running turn on navigation keys, not on scrollBy.
  pressKey(target, amount === "end" ? (direction === 1 ? "End" : "Home") : ARROW[direction]);
  if (amount === "end") {
    target.scrollTo({ top: direction === 1 ? target.scrollHeight : 0 });
    return;
  }
  const distance = amount === "line" ? 60 : target.clientHeight * (amount === "half" ? 0.5 : 0.9);
  target.scrollBy({ top: distance * direction });
}

const sidebarOpen = () => document.querySelector('[data-sidebar-state="expanded"]') !== null;
const focusedArea = () =>
  document.activeElement?.closest("[data-workspace-area]")?.getAttribute("data-workspace-area") ??
  null;

/** Where focus was before the sidebar, and whether going there opened it. */
const sidebarVisit = { from: null as string | null, opened: false };

function enterSidebar(): void {
  if (focusedArea() === "sidebar") return;
  sidebarVisit.from = focusedArea();
  sidebarVisit.opened = !sidebarOpen();
  if (sidebarVisit.opened) runAppCommand("sidebar.toggle");
  requestWorkspaceFocus({ area: "sidebar" });
}

function focusMain(from: string | null = null): void {
  if (terminalCoversChat() || from === "terminal") {
    if (terminalFirstThread.current?.focusTerminal()) return;
  }
  requestWorkspaceFocus({ area: from === "panel" ? "panel" : "conversation" });
}

/** A sidebar that was only opened to look at closes again. */
function leaveSidebar(): void {
  if (sidebarVisit.opened && sidebarOpen()) runAppCommand("sidebar.toggle");
  sidebarVisit.opened = false;
  focusMain(sidebarVisit.from);
}

function toggleSidebar(): void {
  const from = focusedArea();
  const closing = sidebarOpen();
  runAppCommand("sidebar.toggle");
  sidebarVisit.opened = false;
  // T3 Code moves focus to its toggle button; keep it where the keys are useful.
  if (closing) focusMain(from === "sidebar" ? sidebarVisit.from : from);
}

/** When the user last typed in a terminal here; other tmux clients report the same edges. */
let lastTerminalKeyAt = 0;

export function handleTmuxSignal(
  threadKey: string,
  signal: "need" | "left" | "right" | "chat",
): void {
  const thread = terminalFirstThread.current;
  if (thread?.threadKey !== threadKey) return;
  if (signal === "need") thread.installScript();
  else if (Date.now() - lastTerminalKeyAt > 1_500 || readVimMode() !== "terminal") return;
  else if (signal === "left") enterSidebar();
  else if (signal === "chat") thread.openWindow(1);
  else if (document.querySelector('[data-workspace-area="panel"]')) {
    requestWorkspaceFocus({ area: "panel" });
  } // Nothing on the right: Ctrl+L keeps clearing the screen.
  else thread.pressTmuxKey("ctrl-l");
}

function moveFocus(direction: Extract<VimAction, { type: "focus" }>["direction"]): void {
  switch (direction) {
    case "left":
      if (focusedArea() === "panel") focusMain();
      else enterSidebar();
      return;
    case "right":
      if (focusedArea() === "sidebar") leaveSidebar();
      else if (document.querySelector('[data-workspace-area="panel"]'))
        requestWorkspaceFocus({ area: "panel" });
      return;
    case "up":
      if (!terminalCoversChat()) requestWorkspaceFocus({ area: "conversation" });
      return;
    case "down":
      if (!terminalFirstThread.current?.focusTerminal())
        requestWorkspaceFocus({ area: "composer" });
  }
}

function runAction(action: VimAction, router: AppRouter): void {
  const store = useTerminalFirstStore.getState();
  switch (action.type) {
    case "command":
      runAppCommand(action.command);
      return;
    case "navigate":
      void router.navigate({ to: action.to });
      return;
    case "scroll":
      scroll(action);
      return;
    case "focus":
      moveFocus(action.direction);
      return;
    case "insert":
      if (terminalCoversChat()) terminalFirstThread.current?.focusTerminal();
      else requestWorkspaceFocus({ area: "composer" });
      return;
    case "toggle-layout":
      store.toggleLayout();
      return;
    case "sidebar":
      if (action.change === "open") toggleSidebar();
      else if (focusedArea() === "sidebar") leaveSidebar();
      else enterSidebar();
      return;
    case "tree":
      if (focusedArea() === "sidebar" && document.activeElement)
        pressKey(document.activeElement, action.key);
      return;
    case "window":
      terminalFirstThread.current?.openWindow(action.index);
      return;
    case "tmux":
      terminalFirstThread.current?.pressTmuxKey(action.key);
  }
}

/** Number keys answer an agent's open question, and letters pick from the panel launcher. */
function appOwnsKey(event: KeyboardEvent): boolean {
  if (/^[1-9]$/.test(event.key)) {
    return document.querySelector("[data-pending-user-input-options]") !== null;
  }
  if (event.ctrlKey || !document.activeElement?.closest('[data-workspace-area="panel"]'))
    return false;
  const letters = document
    .querySelector("[data-surface-launcher-keys]")
    ?.getAttribute("data-surface-launcher-keys");
  return event.key !== " " && letters?.toLowerCase().includes(event.key.toLowerCase()) === true;
}

export function installVimMode(router: AppRouter): () => void {
  const setPending = (keys: readonly string[]) => {
    const store = useTerminalFirstStore.getState();
    if (keys.length > 0 || store.pendingKeys.length > 0) store.setPendingKeys(keys);
  };

  // A focused button clicks when Space is released, even if its keydown was consumed.
  let swallowSpaceUp = false;
  const onKeyUpCapture = (event: KeyboardEvent) => {
    if (event.key !== " " || !swallowSpaceUp) return;
    swallowSpaceUp = false;
    consume(event);
  };

  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.key === " ") swallowSpaceUp = false;
    const { vim, pendingKeys } = useTerminalFirstStore.getState();
    if (!vim || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (forcedCommandFor(event) || ["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    if (isInsideKeybindingCapture(event.target)) return;
    if (
      isCommandPaletteOpen() ||
      isModelPickerOpen(document) ||
      document.querySelector(ESCAPE_LAYER_SELECTOR)
    ) {
      setPending([]);
      return;
    }
    if (event.metaKey && !event.ctrlKey && !event.altKey && event.key === ";") {
      consume(event);
      setPending([]);
      if (!event.repeat) toggleTerminalFocus();
      return;
    }
    if (event.metaKey && !event.ctrlKey && !event.altKey && /^[1-9]$/.test(event.key)) {
      const thread = terminalFirstThread.current;
      if (!thread || document.querySelector("[data-app-modal]")) return;
      consume(event);
      setPending([]);
      if (!event.repeat) thread.openWindow(Number(event.key));
      return;
    }
    if (readVimMode() === "terminal") lastTerminalKeyAt = Date.now();
    const pageHasKeys =
      document.activeElement?.tagName === "WEBVIEW" ||
      document.getElementById(FILE_PREVIEW_DIALOG_ID) !== null;
    if (pageHasKeys || readVimMode() !== "normal") {
      setPending([]);
      return;
    }
    if (event.key === "Escape") {
      if (pendingKeys.length === 0) return;
      consume(event);
      setPending([]);
      return;
    }
    const token = vimToken(event);
    if (token === null) return;
    const leading = pendingKeys.length === 0;
    if (leading && appOwnsKey(event)) return;
    // Settings, Usage and Pull Requests keep their own single-key shortcuts.
    const inChat =
      document.querySelector("[data-chat-column]") !== null &&
      document.querySelector("[data-app-modal]") === null;
    if (leading && !inChat && token !== "<Space>" && token !== ":") return;

    const match = matchVimKeys([...pendingKeys, token]);
    if (token === "<Space>") swallowSpaceUp = true;
    if (match.type === "pending") {
      consume(event);
      setPending([...pendingKeys, token]);
      return;
    }
    if (match.type === "none") {
      // Unmapped letters do nothing, instead of starting a message; unmapped chords pass through.
      if (!leading || !event.ctrlKey) consume(event);
      setPending([]);
      return;
    }
    consume(event);
    setPending([]);
    const { action } = match.binding;
    if (event.repeat && action.type !== "scroll") return;
    runAction(action, router);
  };

  // Bubble phase: menus, dictation and queued edits dismiss on Escape first.
  const onKeyDown = (event: KeyboardEvent) => {
    if (!useTerminalFirstStore.getState().vim) return;
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR)) return;
    const active = document.activeElement;
    if (readVimMode(active) !== "insert") return;
    // Rename fields and the like already close on Escape; a page's filter box would keep focus.
    const area = active?.closest("[data-workspace-area]")?.getAttribute("data-workspace-area");
    if (area !== "composer" && area !== "pull-requests") return;
    consume(event);
    enterNormalMode();
  };

  const applyLayout = () => {
    document.documentElement.dataset.tfLayout = useTerminalFirstStore.getState().layout;
  };
  applyLayout();
  const stopLayout = useTerminalFirstStore.subscribe(applyLayout);
  window.addEventListener("keydown", onKeyDownCapture, true);
  window.addEventListener("keyup", onKeyUpCapture, true);
  window.addEventListener("keydown", onKeyDown);
  return () => {
    stopLayout();
    window.removeEventListener("keydown", onKeyDownCapture, true);
    window.removeEventListener("keyup", onKeyUpCapture, true);
    window.removeEventListener("keydown", onKeyDown);
  };
}
