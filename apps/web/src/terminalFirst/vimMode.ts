import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import {
  ESCAPE_LAYER_SELECTOR,
  TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR,
} from "../components/chat/composerFocusRedirect";
import { isEditableFocused } from "../lib/editableFocus";
import { FILE_PREVIEW_DIALOG_ID } from "../lib/previewFocus";
import { cancelWorkspaceFocusRequest, requestWorkspaceFocus } from "../lib/workspaceFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import {
  selectActiveRightPanel,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import type { AppRouter } from "../router";
import { dockFloatingPreviewInPanel } from "../components/preview/agentOpenedPreviews";
import { focusActivePanelTerminal } from "../lib/terminalFocus";
import { setActivePreviewTab } from "../previewStateStore";
import { isInsideKeybindingCapture, registerMenuAction } from "../shortcuts/dispatcher";
import { readThreadShell } from "../state/entities";
import { forcedCommandFor, runAppCommand } from "./forcedCommand";
import { diffNavigator } from "./diffNavigator";
import { enterSubagents, moveInSubagents, returnToSubagents } from "./subagentList";
import { type ResizeDirection, resizeSection } from "./resize";
import { useTerminalFirstStore } from "./store";
import { terminalFirstThread } from "./threadBridge";
import {
  DIFF_BINDINGS,
  matchVimKeys,
  PANEL_BINDINGS,
  PANEL_PAGE_BINDINGS,
  SUBAGENT_BINDINGS,
  SUBAGENT_LIST_BINDINGS,
  TAB_BINDINGS,
  TYPING_BINDINGS,
  VIM_BINDINGS,
  type VimAction,
  type VimBinding,
  vimContinuations,
  vimToken,
} from "./vimKeymap";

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

/** The Claude split the focus is in, if any. Its areas have the same names as the main chat's. */
const focusedSplit = () =>
  document.activeElement?.closest<HTMLElement>("[data-side-chat-pane]") ?? null;
const inPanel = () => document.activeElement?.closest('[data-workspace-area="panel"]') != null;

function rightPanel() {
  const threadRef = terminalFirstThread.current?.threadRef ?? null;
  const { byThreadKey } = useRightPanelStore.getState();
  return { threadRef, ...selectThreadRightPanelState(byThreadKey, threadRef) };
}

const COMPOSER_INPUT = '[data-workspace-area="composer"] [contenteditable="true"]';
const CONVERSATION = '[data-workspace-area="conversation"]';

function focusIn(scope: ParentNode, selector: string): boolean {
  const target = scope.querySelector<HTMLElement>(selector);
  const inner = target?.querySelector<HTMLElement>("[data-workspace-focus-default]") ?? target;
  inner?.focus({ preventScroll: true });
  return inner !== null && document.activeElement === inner;
}

/** Puts the cursor in a new split's message box once it is on screen. */
export function focusActiveSplit(threadRef: ScopedThreadRef): void {
  const { activeSurfaceId } = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    threadRef,
  );
  if (!activeSurfaceId?.startsWith("thread:")) return;
  const threadId = CSS.escape(activeSurfaceId.slice("thread:".length));
  requestWorkspaceFocus({
    area: "panel",
    selector: `[data-side-chat-pane="${threadId}"] ${COMPOSER_INPUT}`,
  });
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
  const split = focusedSplit();
  const conversation =
    split === null && terminalCoversChat()
      ? null
      : (split ?? document).querySelector<HTMLElement>(CONVERSATION);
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
  const split = focusedSplit();
  const root = split
    ? split.querySelector("[data-thread-find-key]")
    : area?.getAttribute("data-workspace-area") === "panel"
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
    new KeyboardEvent("keydown", {
      key,
      code: key,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
    }),
  );
}

/** The focused row of a file tree. Trees live in a shadow root and move with the arrow keys. */
function focusedTreeRow(): Element | null {
  if (!inPanel()) return null;
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active?.closest('[role="tree"], [role="treeitem"]') ? active : null;
}

/** With the files panel focused but no row, the first key goes to its tree. */
function enterTree(): boolean {
  const { byThreadKey } = useRightPanelStore.getState();
  if (!inPanel() || selectActiveRightPanel(byThreadKey, rightPanel().threadRef) !== "files")
    return false;
  for (const host of document.querySelectorAll('[data-workspace-area="panel"] *')) {
    const row = host.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"]');
    if (!row) continue;
    row.focus();
    return true;
  }
  return false;
}

function scroll({ amount, direction }: Extract<VimAction, { type: "scroll" }>): void {
  const active = document.activeElement;
  const area = active?.closest("[data-workspace-area]") ?? null;
  // The sidebar already moves between rows with the arrows.
  if (active && area?.getAttribute("data-workspace-area") === "sidebar" && amount === "line") {
    pressKey(active, ARROW[direction]);
    return;
  }
  if (amount === "line") {
    const row = focusedTreeRow();
    if (row) {
      pressKey(row, ARROW[direction]);
      return;
    }
    if (enterTree()) return;
  }
  if (terminalCoversChat() && !inPanel()) return;
  const target = scrollTarget(area);
  if (!target) return;
  if (inPanel()) diffNavigator.current?.({ type: "scrolled" });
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
  sidebarVisit.from = inPanel() ? "panel" : focusedArea();
  sidebarVisit.opened = !sidebarOpen();
  if (sidebarVisit.opened) runAppCommand("sidebar.toggle");
  requestWorkspaceFocus({ area: "sidebar" });
}

function focusMain(from: string | null = null): void {
  if (terminalCoversChat() || from === "terminal") {
    if (terminalFirstThread.current?.focusTerminal()) return;
  }
  requestWorkspaceFocus({
    area: from === "panel" || from === "composer" ? from : "conversation",
  });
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
  signal: "need" | "left" | "right" | "chat" | { readonly resize: ResizeDirection },
): void {
  const thread = terminalFirstThread.current;
  if (thread?.threadKey !== threadKey) return;
  if (signal === "need") thread.installScript();
  else if (Date.now() - lastTerminalKeyAt > 1_500 || readVimMode() !== "terminal") return;
  else if (typeof signal === "object") resizeFocused(signal.resize);
  else if (signal === "left") enterSidebar();
  else if (signal === "chat") thread.openWindow(1);
  else if (rightPanel().isOpen) focusPanel(false);
  // Nothing on the right: Ctrl+L keeps clearing the screen.
  else thread.pressTmuxKey("ctrl-l");
}

/** Typing in one Claude and moving to another keeps you typing, as between tmux panes. */
function focusPanel(typing: boolean): void {
  const split = typing ? document.querySelector("[data-tf-split]") : null;
  if (!split || !focusIn(split, COMPOSER_INPUT)) requestWorkspaceFocus({ area: "panel" });
}

function splitBeside(direction: 1 | -1): Element | null {
  const current = document.activeElement?.closest("[data-tf-split]");
  const splits = [...document.querySelectorAll("[data-tf-split]")];
  return current ? (splits[splits.indexOf(current) + direction] ?? null) : null;
}

function moveFocus(direction: Extract<VimAction, { type: "focus" }>["direction"]): void {
  const typing = readVimMode() === "insert";
  switch (direction) {
    case "left":
      if (!inPanel()) enterSidebar();
      else focusMain(typing ? "composer" : null);
      return;
    case "right":
      if (focusedArea() === "sidebar") leaveSidebar();
      else if (inPanel()) return;
      else if (rightPanel().isOpen) focusPanel(typing);
      else runAppCommand("rightPanel.toggle");
      return;
    case "up":
    case "down": {
      const beside = splitBeside(direction === "up" ? -1 : 1);
      if (beside) {
        focusIn(beside, typing ? COMPOSER_INPUT : CONVERSATION);
        return;
      }
      const split = focusedSplit();
      if (split) {
        if (!typing) focusIn(split, direction === "up" ? CONVERSATION : COMPOSER_INPUT);
      } else if (direction === "up") {
        if (!terminalCoversChat()) requestWorkspaceFocus({ area: "conversation" });
      } else if (!terminalFirstThread.current?.focusTerminal()) {
        requestWorkspaceFocus({ area: "composer" });
      }
    }
  }
}

/** On what it is doing, not its message box, so j and k scroll and q goes back. */
function focusOpenedSubagent(): void {
  const { activeSurfaceId } = rightPanel();
  if (!activeSurfaceId?.startsWith("thread:")) return;
  const threadId = CSS.escape(activeSurfaceId.slice("thread:".length));
  requestWorkspaceFocus({
    area: "panel",
    selector: `[data-side-chat-pane="${threadId}"] ${CONVERSATION}`,
  });
}

const webPageFocused = () => document.activeElement?.tagName === "WEBVIEW";

/** Puts the keyboard in the terminal or web page the panel shows. */
function enterPanelPage(): void {
  const { threadRef } = rightPanel();
  if (!threadRef) return;
  focusActivePanelTerminal(threadRef);
  const tabId = document
    .querySelector("[data-browser-surface-slot][data-browser-surface-visible]")
    ?.getAttribute("data-browser-surface-slot");
  if (!tabId) return;
  document
    .querySelector<HTMLElement>(`[data-preview-viewport="${CSS.escape(tabId)}"] webview`)
    ?.focus();
}

/**
 * Shows the next tab of the open panel. From outside the panel the focus stays where it is. Inside,
 * a tab never takes the keyboard unless you were already typing, so the same key can move on.
 */
function switchPanelTab(direction: 1 | -1): boolean {
  const { threadRef, isOpen, surfaces, activeSurfaceId } = rightPanel();
  const at = surfaces.findIndex(({ id }) => id === activeSurfaceId);
  const next = surfaces.at((at + direction) % surfaces.length);
  if (!threadRef || !isOpen || !next) return false;
  const inside = inPanel() || webPageFocused();
  const typing = readVimMode() !== "normal";
  useRightPanelStore.getState().activateSurface(threadRef, next.id);
  dockFloatingPreviewInPanel(threadRef);
  if (next.kind === "preview" && next.resourceId) setActivePreviewTab(threadRef, next.resourceId);
  // Showing a tab asks for the focus to follow, into a terminal or a search field if it has one.
  cancelWorkspaceFocusRequest();
  if (!inside) return true;
  if (typing && next.kind === "terminal") focusActivePanelTerminal(threadRef);
  else if (typing && sideChatOpen()) focusActiveSplit(threadRef);
  else {
    document
      .querySelector<HTMLElement>('[data-workspace-area="panel"]')
      ?.focus({ preventScroll: true });
    if (next.kind === "subagents") returnToSubagents();
    else focusOpenedSubagent();
  }
  return true;
}

function changePanel(change: Extract<VimAction, { type: "panel" }>["change"]): void {
  const { threadRef, isOpen } = rightPanel();
  if (!threadRef) return;
  if (change === "subagents" || change === "back") {
    // One you have looked at leaves no tab behind.
    if (change === "back") runAppCommand("rightPanel.close");
    useRightPanelStore.getState().open(threadRef, "subagents");
    if (change === "back") returnToSubagents();
    else enterSubagents();
    return;
  }
  if (!isOpen) return;
  switch (change) {
    case "close":
      runAppCommand("rightPanel.toggle");
      focusMain();
      return;
    case "close-tab":
      runAppCommand("rightPanel.close");
      return;
    case "zoom":
      runAppCommand("rightPanel.toggleMaximized");
      return;
    case "next":
    case "previous":
      switchPanelTab(change === "next" ? 1 : -1);
      return;
    case "enter":
      enterPanelPage();
  }
}

function resizeFocused(direction: ResizeDirection): void {
  resizeSection(direction, {
    sidebar: focusedArea() === "sidebar",
    split: document.activeElement?.closest<HTMLElement>("[data-tf-split]") ?? null,
    terminal:
      useTerminalFirstStore.getState().layout === "split" &&
      document.querySelector('[data-tf-drawer="open"]')
        ? (terminalFirstThread.current?.threadRef ?? null)
        : null,
  });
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
      if (focusedSplit()) focusIn(focusedSplit()!, COMPOSER_INPUT);
      else if (terminalCoversChat()) terminalFirstThread.current?.focusTerminal();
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
      else if (focusedTreeRow()) pressKey(focusedTreeRow()!, action.key);
      return;
    case "window":
      terminalFirstThread.current?.openWindow(action.index);
      return;
    case "tmux":
      terminalFirstThread.current?.pressTmuxKey(action.key);
      return;
    case "cycle-window":
      terminalFirstThread.current?.cycleWindow(action.direction);
      return;
    case "split":
      if (terminalCoversChat() && !inPanel()) terminalFirstThread.current?.pressTmuxKey(action.key);
      else terminalFirstThread.current?.splitClaude();
      return;
    case "panel":
      changePanel(action.change);
      return;
    case "resize":
      resizeFocused(action.direction);
      return;
    case "diff":
      diffNavigator.current?.(action.move);
      return;
    case "subagent":
      moveInSubagents(action.move);
      if (action.move === "open" || action.move === "unfold") focusOpenedSubagent();
      return;
    case "normal":
      enterNormalMode();
      return;
    case "hints":
      store.toggleHints();
      return;
    case "pass":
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

/** Whether the open thread tab is a Claude split. The others are subagents. */
function sideChatOpen(): boolean {
  const { threadRef, surfaces, activeSurfaceId } = rightPanel();
  const surface = surfaces.find(({ id }) => id === activeSurfaceId);
  if (!threadRef || surface?.kind !== "thread") return false;
  const shell = readThreadShell(scopeThreadRef(threadRef.environmentId, surface.threadId));
  return shell?.lineage.sideChat === true;
}

/** Most specific first: a diff's keys, any panel's, then the ones that work everywhere. */
function normalBindings(): readonly VimBinding[] {
  if (!inPanel()) return VIM_BINDINGS;
  const { byThreadKey } = useRightPanelStore.getState();
  const kind = selectActiveRightPanel(byThreadKey, rightPanel().threadRef);
  if (kind === "diff") return [...DIFF_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS];
  if (kind === "subagents") return [...SUBAGENT_LIST_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS];
  if (kind === "linked-thread" || (kind === "thread" && !sideChatOpen()))
    return [...SUBAGENT_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS];
  if (kind === "thread") return [...TAB_BINDINGS, ...VIM_BINDINGS];
  if (kind === "terminal" || kind === "preview")
    return [...PANEL_PAGE_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS];
  return [...PANEL_BINDINGS, ...VIM_BINDINGS];
}

const RESIZE_REPEAT_MS = 700;

export function installVimMode(router: AppRouter): () => void {
  const setPending = (keys: readonly string[], bindings?: readonly VimBinding[]) => {
    const store = useTerminalFirstStore.getState();
    if (keys.length > 0) store.setPendingKeys(keys, vimContinuations(keys, bindings));
    else if (store.pendingKeys.length > 0) store.setPendingKeys(keys);
  };

  let resizeRepeatUntil = 0;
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
    // iTerm2's and Safari's tab keys, wherever the keyboard is. With no panel they switch threads.
    if (
      event.metaKey &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      (event.code === "BracketRight" || event.code === "BracketLeft") &&
      document.querySelector("[data-app-modal]") === null &&
      switchPanelTab(event.code === "BracketRight" ? 1 : -1)
    ) {
      consume(event);
      setPending([]);
      return;
    }
    if (readVimMode() === "terminal") lastTerminalKeyAt = Date.now();
    const pageHasKeys =
      webPageFocused() || document.getElementById(FILE_PREVIEW_DIALOG_ID) !== null;
    const mode = readVimMode();
    const typing = mode === "insert" && focusedArea() === "composer";
    if (pageHasKeys || (mode !== "normal" && !typing)) {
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
    if (token === null) {
      setPending([]);
      return;
    }
    const leading = pendingKeys.length === 0;
    if (leading && !typing && appOwnsKey(event)) return;
    // Settings, Usage and Pull Requests keep their own single-key shortcuts.
    const inChat =
      document.querySelector("[data-chat-column]") !== null &&
      document.querySelector("[data-app-modal]") === null;
    if (leading && !inChat && token !== "<Space>" && token !== ":") return;

    const bindings = typing ? TYPING_BINDINGS : normalBindings();
    // Like tmux's repeat-time: more resize keys right after one need no prefix.
    const repeated =
      leading && Date.now() < resizeRepeatUntil && matchVimKeys(["<C-a>", token], bindings);
    const match =
      repeated && repeated.type === "match" && repeated.binding.action.type === "resize"
        ? repeated
        : matchVimKeys([...pendingKeys, token], bindings);
    // Text, and Enter on whatever has focus.
    if (leading && match.type === "none" && (typing || ["<CR>", "<BS>"].includes(token))) return;
    // Alone, Ctrl+K keeps deleting to the end of the line.
    if (typing && token === "<C-k>" && leading && !splitBeside(-1)) return;
    if (match.type === "match" && match.binding.action.type === "pass") {
      setPending([]);
      return;
    }
    if (token === "<Space>") swallowSpaceUp = true;
    if (match.type === "pending") {
      consume(event);
      setPending([...pendingKeys, token], bindings);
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
    if (event.repeat && !["scroll", "diff", "resize", "subagent"].includes(action.type)) return;
    if (event.repeat && token === "<CR>") return;
    resizeRepeatUntil = action.type === "resize" ? Date.now() + RESIZE_REPEAT_MS : 0;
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
  // The desktop app sends the same keys here while a web page has the keyboard.
  const menuActions = ([1, -1] as const).map((direction) => {
    const command = direction === 1 ? "thread.next" : "thread.previous";
    return registerMenuAction(command, () => {
      if (!useTerminalFirstStore.getState().vim || !switchPanelTab(direction))
        runAppCommand(command);
    });
  });
  window.addEventListener("keydown", onKeyDownCapture, true);
  window.addEventListener("keyup", onKeyUpCapture, true);
  window.addEventListener("keydown", onKeyDown);
  return () => {
    stopLayout();
    for (const unregister of menuActions) unregister();
    window.removeEventListener("keydown", onKeyDownCapture, true);
    window.removeEventListener("keyup", onKeyUpCapture, true);
    window.removeEventListener("keydown", onKeyDown);
  };
}
