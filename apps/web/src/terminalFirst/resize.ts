import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useEffectEvent } from "react";

import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { useTerminalFirstStore } from "./store";

export type ResizeDirection = "left" | "right" | "up" | "down" | "reset";

const STEP_X = 48;
const STEP_Y = 40;
const MIN_SPLIT_HEIGHT = 180;
const DEFAULT_DRAWER_HEIGHT = 320;

interface ResizableSection {
  readonly width: number;
  /** Clamps and remembers the width; null goes back to the default. */
  readonly setWidth: (width: number | null) => void;
}

/** The sections beside the chat that are on screen and can change width. */
const sections: { sidebar: ResizableSection | null; panel: ResizableSection | null } = {
  sidebar: null,
  panel: null,
};

export function useKeyboardResize(
  name: keyof typeof sections,
  width: number,
  setWidth: ResizableSection["setWidth"],
  enabled = true,
): void {
  const read = useEffectEvent(() => width);
  const write = useEffectEvent(setWidth);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the window-level resize keys reach a section's own width state
  useEffect(() => {
    if (!enabled) return;
    const section: ResizableSection = {
      get width() {
        return read();
      },
      setWidth: (value) => write(value),
    };
    sections[name] = section;
    return () => {
      if (sections[name] === section) sections[name] = null;
    };
  }, [name, enabled]);
}

/** Moves the divider between two stacked Claudes. Their heights are kept as shares. */
export function moveSplitDivider(lower: HTMLElement, distance: number): void {
  const splits = [...document.querySelectorAll<HTMLElement>("[data-tf-split]")];
  const at = splits.indexOf(lower);
  const upper = splits[at - 1];
  if (!upper) return;
  const heights = splits.map((split) => split.getBoundingClientRect().height);
  const least = MIN_SPLIT_HEIGHT - heights[at - 1]!;
  const most = heights[at]! - MIN_SPLIT_HEIGHT;
  if (least > most) return;
  const moved = Math.max(least, Math.min(most, distance));
  heights[at - 1]! += moved;
  heights[at]! -= moved;
  useTerminalFirstStore.setState({
    splitHeights: Object.fromEntries(
      splits.map((split, index) => [split.dataset.tfSplit!, heights[index]!]),
    ),
  });
}

/**
 * Moves the divider beside the focused section, as tmux's resize-pane does for a pane: left and
 * right for the sidebar or the panel, up and down for stacked Claudes or a split terminal.
 */
export function resizeSection(
  direction: ResizeDirection,
  focus: {
    readonly sidebar: boolean;
    readonly split: HTMLElement | null;
    readonly terminal: ScopedThreadRef | null;
  },
): void {
  const { panel } = sections;
  const sidebar = document.querySelector('[data-sidebar-state="expanded"]')
    ? sections.sidebar
    : null;
  const beside = focus.sidebar ? sidebar : (panel ?? sidebar);
  if (direction === "reset") {
    useTerminalFirstStore.setState({ splitHeights: {} });
    beside?.setWidth(null);
    return;
  }
  if (direction === "left" || direction === "right") {
    if (!beside) return;
    const distance = direction === "right" ? STEP_X : -STEP_X;
    beside.setWidth(beside.width + (beside === panel ? -distance : distance));
    return;
  }
  const distance = direction === "down" ? STEP_Y : -STEP_Y;
  if (focus.split) {
    const next = focus.split.nextElementSibling;
    // The divider under the focused one; the last one moves the divider above it.
    const lower = next instanceof HTMLElement && next.matches("[data-tf-split]") ? next : null;
    moveSplitDivider(lower ?? focus.split, distance);
    return;
  }
  const drawer = document.querySelector<HTMLElement>(
    '[data-tf-drawer="open"] [data-terminal-owner="drawer"]',
  );
  if (!focus.terminal || !drawer) return;
  const height = drawer.getBoundingClientRect().height || DEFAULT_DRAWER_HEIGHT;
  useTerminalUiStateStore
    .getState()
    .setTerminalHeight(focus.terminal, Math.max(MIN_SPLIT_HEIGHT, height - distance));
}
