import type { KeybindingCommand } from "@t3tools/contracts/keybindings";

/** Keydowns that stand for a command, whatever keys the user bound to it. */
const forcedCommands = new WeakMap<object, KeybindingCommand>();

export function forcedCommandFor(event: object): KeybindingCommand | null {
  return forcedCommands.get(event) ?? null;
}

/**
 * Runs an app command through the same listeners a shortcut would reach, so every scope keeps its
 * own guards. `resolveShortcutCommand` reads the mark. Returns whether a handler took it.
 */
export function runAppCommand(command: KeybindingCommand): boolean {
  const event = new KeyboardEvent("keydown", {
    // No keyboard has it and nothing binds it, so an unhandled event does nothing.
    key: "F24",
    code: "F24",
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
  });
  forcedCommands.set(event, command);
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
}
