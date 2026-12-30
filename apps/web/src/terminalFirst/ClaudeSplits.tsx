import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Fragment, type PointerEvent, type ReactNode } from "react";

import { type RightPanelSurface, type ThreadSurface, useRightPanelStore } from "../rightPanelStore";
import { useQuietThreadShell } from "../state/entities";
import { moveSplitDivider } from "./resize";
import { useTerminalFirstStore } from "./store";

/**
 * Side chats open together, stacked like tmux panes, instead of one tab at a time. The focused one
 * is the panel's active tab. A subagent still has the panel to itself.
 */
export function ClaudeSplits(props: {
  readonly threadRef: ScopedThreadRef;
  readonly active: ThreadSurface;
  readonly surfaces: readonly RightPanelSurface[];
  readonly children: (surface: ThreadSurface) => ReactNode;
}) {
  const { threadRef, active } = props;
  const stacked =
    useQuietThreadShell(scopeThreadRef(threadRef.environmentId, active.threadId))?.lineage
      .sideChat === true;
  return props.surfaces.map((surface) =>
    surface.kind === "thread" && (stacked || surface.id === active.id) ? (
      <Split
        key={surface.id}
        threadRef={threadRef}
        surface={surface}
        active={surface.id === active.id}
      >
        {props.children(surface)}
      </Split>
    ) : (
      <Fragment key={surface.id} />
    ),
  );
}

function Split(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surface: ThreadSurface;
  readonly active: boolean;
  readonly children: ReactNode;
}) {
  const { threadRef, surface, active } = props;
  const shell = useQuietThreadShell(scopeThreadRef(threadRef.environmentId, surface.threadId));
  const share = useTerminalFirstStore(({ splitHeights }) => {
    const heights = Object.values(splitHeights);
    // One opened after a resize gets an average share.
    return (
      splitHeights[surface.id] ??
      (heights.length === 0 ? 1 : heights.reduce((sum, height) => sum + height, 0) / heights.length)
    );
  });
  if (!active && shell?.lineage.sideChat !== true) return null;
  return (
    <div
      data-tf-split={surface.id}
      className="relative flex min-h-0 flex-1 flex-col"
      style={{ flexGrow: share }}
      onFocusCapture={() => {
        if (!active) useRightPanelStore.getState().activateSurface(threadRef, surface.id);
      }}
    >
      <div data-tf-split-handle aria-hidden onPointerDown={dragDivider} />
      {props.children}
    </div>
  );
}

/** Follows the pointer from the divider above a split until it is released. */
function dragDivider(event: PointerEvent<HTMLElement>): void {
  const handle: HTMLElement = event.currentTarget;
  const split = handle.parentElement;
  if (event.button !== 0 || !split) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  const drag = new AbortController();
  handle.addEventListener(
    "pointermove",
    (move) => moveSplitDivider(split, move.clientY - split.getBoundingClientRect().top),
    { signal: drag.signal },
  );
  handle.addEventListener("lostpointercapture", () => drag.abort(), { signal: drag.signal });
}
