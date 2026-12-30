import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { parseFileUrlHref, splitFilePathPosition } from "@t3tools/shared/fileLinks";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";

import { terminalFirstThread } from "./threadBridge";

/** Opens a path in the thread's Neovim. False when no thread on this host is on screen. */
export function openInNeovim(environmentId: EnvironmentId, target: string): boolean {
  const thread = terminalFirstThread.current;
  // Settings opens its own files over the chat, where the terminal would stay hidden.
  if (thread?.environmentId !== environmentId || document.querySelector("[data-app-modal]"))
    return false;
  const url = /^file:\/\//iu.test(target) ? parseFileUrlHref(target) : null;
  const { path, line, column } = url
    ? splitFilePathPosition(safeDecodeURIComponent(url.path), url.hash)
    : splitFilePathPosition(target);
  thread.openFile(path, line, column);
  return true;
}
