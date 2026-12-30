export type SubagentMove = "next" | "previous" | "first" | "last" | "open" | "fold" | "unfold";

const LIST = "[data-tf-subagents]";
const ROW = "[data-tf-subagent]";
const VIEWPORT = '[data-slot="scroll-area-viewport"]';

/** The row the cursor was last on, and how far down the list it was. */
const last = { key: "", scrollTop: 0 };

function select(row: HTMLElement | undefined, viewport: HTMLElement | null): void {
  if (!row) return;
  row.focus({ preventScroll: true });
  last.key = row.dataset.tfSubagent ?? "";
  if (!viewport) return;
  // Keeps the next row in sight.
  const margin = row.offsetHeight;
  const box = viewport.getBoundingClientRect();
  const { top, bottom } = row.getBoundingClientRect();
  if (top - margin < box.top) viewport.scrollTop -= box.top - top + margin;
  else if (bottom + margin > box.bottom) viewport.scrollTop += bottom - box.bottom + margin;
  last.scrollTop = viewport.scrollTop;
}

function focusRow(match: (rows: readonly HTMLElement[]) => HTMLElement | undefined): void {
  const until = performance.now() + 1_500;
  const attempt = () => {
    const list = document.querySelector<HTMLElement>(LIST);
    const viewport = list?.querySelector<HTMLElement>(VIEWPORT) ?? null;
    const rows = [...(list?.querySelectorAll<HTMLElement>(ROW) ?? [])];
    const late = performance.now() > until;
    const row = match(rows) ?? (late ? rows[0] : undefined);
    if (row) select(row, viewport);
    else if (!late) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/** Into the list once it is on screen. */
export function enterSubagents(): void {
  focusRow((rows) => rows[0]);
}

/** Back to the row the cursor was on. The list starts again at its top, without rows further down. */
export function returnToSubagents(): void {
  focusRow((rows) => {
    const row = rows.find(({ dataset }) => dataset.tfSubagent === last.key);
    if (!row) rows[0]?.closest(VIEWPORT)?.scrollTo({ top: last.scrollTop });
    return row ?? (last.key === "" ? rows[0] : undefined);
  });
}

/** The cursor in the subagents list is the focused row. Only rows near the screen are mounted. */
export function moveInSubagents(move: SubagentMove): void {
  const list = document.querySelector<HTMLElement>(LIST);
  if (!list) return;
  const viewport = list.querySelector<HTMLElement>(VIEWPORT);
  const rows = () => [...list.querySelectorAll<HTMLElement>(ROW)];
  if (move === "first" || move === "last") {
    viewport?.scrollTo({ top: move === "first" ? 0 : viewport.scrollHeight });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => select(rows().at(move === "first" ? 0 : -1), viewport)),
    );
    return;
  }
  const all = rows();
  const current = document.activeElement?.closest<HTMLElement>(ROW);
  const box = (viewport ?? list).getBoundingClientRect();
  const onScreen = (row: HTMLElement) => {
    const { top, bottom } = row.getBoundingClientRect();
    return top >= box.top && bottom <= box.bottom;
  };
  // After scrolling away from it, the cursor is picked up from what is on screen.
  if (!current || !onScreen(current)) {
    select(all.find(onScreen) ?? all[0], viewport);
    return;
  }
  if (move === "next" || move === "previous") {
    select(all[all.indexOf(current) + (move === "next" ? 1 : -1)], viewport);
    return;
  }
  // A workflow phase folds itself; a workflow has a button for it at the end of its row.
  const fold = current.matches("[aria-expanded]")
    ? current
    : current.parentElement?.querySelector<HTMLElement>(":scope > [aria-expanded]");
  const folded = fold?.getAttribute("aria-expanded") === "false";
  if (move === "fold") {
    if (fold && !folded) fold.click();
  } else if (fold && folded && (move === "unfold" || !current.matches("button"))) fold.click();
  else {
    last.key = current.dataset.tfSubagent ?? "";
    last.scrollTop = viewport?.scrollTop ?? 0;
    current.click();
  }
}
