import type { AppRouter } from "../router";
import { ITERM_PROFILE } from "./itermProfile.generated";
import { onTmuxSignal } from "./tmuxSessions";
import "./terminalFirst.css";
import { handleTmuxSignal, installVimMode } from "./vimMode";

/** Applies the theme and starts vim navigation. Runs before the chat adds its keys. */
export function installTerminalFirst(router: AppRouter): () => void {
  const root = document.documentElement;
  root.style.setProperty("--tf-font", `"${ITERM_PROFILE.fontFamily}"`);
  root.dataset.terminalFirst = "";
  const stopSignals = onTmuxSignal(handleTmuxSignal);
  const stopVim = installVimMode(router);
  return () => {
    stopSignals();
    stopVim();
  };
}
