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

type Choice = FoodChoice["id"] | "not_food";

/** One line of the receipt in the review list. Only a row with a food can be checked. */
export type ReceiptRow = {
  /** The alias key. */
  text: string;
  /** A food line's draft has the same units. */
  units: number;
  line:
    | { kind: "food"; draft: Draft; checked: boolean; suggested: boolean }
    | { kind: "needs_food" }
    | { kind: "not_food" };
};

export type ReceiptReview = {
  rows: ReceiptRow[];
  /** What the server already remembers for a text. */
  linked: ReadonlyMap<string, Choice>;
};

export type ReceiptEvent =
  | { type: "toggle"; index: number }
  | { type: "pick"; index: number; food: FoodChoice }
  | { type: "not_food"; index: number }
  | { type: "is_food"; index: number }
  | (DraftEdit & { index: number });

export function receiptReview(
  items: readonly ReceiptItem[],
  context: UnpackContext,
): ReceiptReview {
  const linked = new Map<string, Choice>();
  const rows = items.map(({ text, units, match }): ReceiptRow => {
    if (match.kind === "unknown") return { text, units, line: { kind: "needs_food" } };
    if (match.kind === "not_food") {
      linked.set(text, "not_food");
      return { text, units, line: { kind: "not_food" } };
    }
    if (match.kind === "known") linked.set(text, match.food.id);
    const draft = draftFor(match.food, context, { units });
    return {
      text,
      units,
      line: { kind: "food", draft, checked: true, suggested: match.kind === "suggested" },
    };
  });
  return { rows, linked };
}

export function receipt(
  review: ReceiptReview,
  event: ReceiptEvent,
  context: UnpackContext,
): ReceiptReview {
  const { rows } = review;
  const target = rows[event.index];
  if (!target) return review;
  const sameText = (change: (row: ReceiptRow) => ReceiptRow["line"]) =>
    rows.map((row) => (row.text === target.text ? { ...row, line: change(row) } : row));
  const onTarget = (change: (row: ReceiptRow) => ReceiptRow) =>
    rows.map((row, i) => (i === event.index ? change(row) : row));
  const withRows = (next: ReceiptRow[]) => ({ ...review, rows: next });

  switch (event.type) {
    case "toggle":
      return withRows(
        onTarget((row) =>
          row.line.kind === "food"
            ? { ...row, line: { ...row.line, checked: !row.line.checked } }
            : row,
        ),
      );
    case "pick":
      return withRows(
        sameText((row) => ({
          kind: "food",
          draft: draftFor(event.food, context, { units: row.units }),
          checked: true,
          suggested: false,
        })),
      );
    case "not_food":
      return withRows(sameText(() => ({ kind: "not_food" })));
    case "is_food":
      return withRows(sameText(() => ({ kind: "needs_food" })));
    case "set_location":
    case "set_expiry":
    case "set_units":
    case "set_pack_size":
      return withRows(
        onTarget((row) => {
          if (row.line.kind !== "food") return row;
          const draft = editDraft(row.line.draft, event, context);
          return { ...row, units: draft.units, line: { ...row.line, draft } };
        }),
      );
  }
}

/**
 * One add for every checked row, and one link for every text whose choice differs from what
 * the server remembers. A text's choice is the food of a checked row or not food; an unchecked
 * suggestion is no choice, so it links nothing.
 */
export function commitReceipt(
  { rows, linked }: ReceiptReview,
  context: UnpackContext,
): { entries: SessionEntry[]; send: Command[] } {
  const entries: SessionEntry[] = [];
  const adds: Command[] = [];
  const chosen = new Map<string, Choice>();
  for (const { text, line } of rows) {
    if (line.kind === "needs_food" || (line.kind === "food" && !line.checked)) continue;
    if (line.kind === "food") {
      const added = commit(line.draft, context);
      entries.push(added.entry);
      adds.push(...added.send);
    }
    if (!chosen.has(text)) chosen.set(text, line.kind === "food" ? line.draft.food.id : "not_food");
  }
  const links = [...chosen]
    .filter(([text, choice]) => choice !== linked.get(text))
    .map(
      ([text, choice]): Command => ({
        type: "link_receipt_text",
        id: context.newId(),
        occurred_at: context.now(),
        text,
        food_id: choice === "not_food" ? null : choice,
      }),
    );
  return { entries, send: [...adds, ...links] };
}
