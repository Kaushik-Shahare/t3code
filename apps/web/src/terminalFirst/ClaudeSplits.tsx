import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Fragment, type ReactNode } from "react";

import { type RightPanelSurface, type ThreadSurface, useRightPanelStore } from "../rightPanelStore";
import { useQuietThreadShell } from "../state/entities";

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
  if (!active && shell?.lineage.sideChat !== true) return null;
  return (
    <div
      data-tf-split
      className="flex min-h-0 flex-1 flex-col"
      onFocusCapture={() => {
        if (!active) useRightPanelStore.getState().activateSurface(threadRef, surface.id);
      }}
    >
      {props.children}
    </div>
  );
}
