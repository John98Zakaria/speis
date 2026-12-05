import type { Command } from "../data/speis";
import type { FoodChoice, ReceiptItem } from "../ui/model";
import {
  commit,
  type Draft,
  type DraftEdit,
  draftFor,
  editDraft,
  type SessionEntry,
  type UnpackContext,
} from "./unpack";

export type FoodId = FoodChoice["id"];

/** One line of the receipt in the review list. Only a row with a food can be checked. */
export type ReceiptRow = {
  /** The alias key. */
  text: string;
  /** What the server already remembers for the text. */
  linked: FoodId | "not_food" | null;
  line:
    | { kind: "food"; draft: Draft; checked: boolean; suggested: boolean }
    | { kind: "needs_food"; units: number }
    | { kind: "not_food"; units: number };
};

export type ReceiptEvent =
  | { type: "toggle"; index: number }
  | { type: "pick"; index: number; food: FoodChoice }
  | { type: "not_food"; index: number }
  | { type: "is_food"; index: number }
  | (DraftEdit & { index: number });

export function receiptRows(items: readonly ReceiptItem[], context: UnpackContext): ReceiptRow[] {
  return items.map(({ text, units, match }): ReceiptRow => {
    if (match.kind === "unknown")
      return { text, linked: null, line: { kind: "needs_food", units } };
    if (match.kind === "not_food") {
      return { text, linked: "not_food", line: { kind: "not_food", units } };
    }
    return {
      text,
      linked: match.kind === "known" ? match.food.id : null,
      line: {
        kind: "food",
        draft: draftFor(match.food, context, { units }),
        checked: true,
        suggested: match.kind === "suggested",
      },
    };
  });
}

export function rowUnits(row: ReceiptRow): number {
  return row.line.kind === "food" ? row.line.draft.units : row.line.units;
}

export function receipt(
  rows: readonly ReceiptRow[],
  event: ReceiptEvent,
  context: UnpackContext,
): ReceiptRow[] {
  const target = rows[event.index];
  if (!target) return [...rows];
  const sameText = (change: (row: ReceiptRow) => ReceiptRow["line"]) =>
    rows.map((row) => (row.text === target.text ? { ...row, line: change(row) } : row));
  const onTarget = (change: (line: ReceiptRow["line"]) => ReceiptRow["line"]) =>
    rows.map((row, i) => (i === event.index ? { ...row, line: change(row.line) } : row));

  switch (event.type) {
    case "toggle":
      return onTarget((line) =>
        line.kind === "food" ? { ...line, checked: !line.checked } : line,
      );
    case "pick":
      return sameText((row) => ({
        kind: "food",
        draft: draftFor(event.food, context, { units: rowUnits(row) }),
        checked: true,
        suggested: false,
      }));
    case "not_food":
      return sameText((row) => ({ kind: "not_food", units: rowUnits(row) }));
    case "is_food":
      return sameText((row) => ({ kind: "needs_food", units: rowUnits(row) }));
    case "set_location":
    case "set_expiry":
    case "set_units":
      return onTarget((line) =>
        line.kind === "food" ? { ...line, draft: editDraft(line.draft, event, context) } : line,
      );
  }
}

/** What the household chose for a text: a food it adds, not food, or nothing to remember. */
function choice(rows: readonly ReceiptRow[]): FoodId | "not_food" | null {
  for (const { line } of rows) {
    if (line.kind === "not_food") return "not_food";
    if (line.kind === "food" && line.checked) return line.draft.food.id;
  }
  return null;
}

/**
 * One add for every checked row, and one link for every text whose choice differs from what
 * the server remembers. An unchecked suggestion is no choice, so it links nothing.
 */
export function commitReceipt(
  rows: readonly ReceiptRow[],
  context: UnpackContext,
): { entries: SessionEntry[]; send: Command[] } {
  const entries: SessionEntry[] = [];
  const send: Command[] = [];
  for (const { line } of rows) {
    if (line.kind !== "food" || !line.checked) continue;
    const added = commit(line.draft, context);
    entries.push(added.entry);
    send.push(...added.send);
  }
  for (const text of new Set(rows.map((row) => row.text))) {
    const withText = rows.filter((row) => row.text === text);
    const chosen = choice(withText);
    if (chosen === null || chosen === withText[0]?.linked) continue;
    send.push({
      type: "link_receipt_text",
      id: context.newId(),
      occurred_at: context.now(),
      text,
      food_id: chosen === "not_food" ? null : chosen,
    });
  }
  return { entries, send };
}
