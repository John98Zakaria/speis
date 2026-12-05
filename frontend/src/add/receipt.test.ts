import { describe, expect, it } from "vitest";
import type { FoodChoice, Location, ReceiptItem } from "../ui/model";
import { commitReceipt, type ReceiptEvent, type ReceiptRow, receipt, receiptRows } from "./receipt";

const locations: Location[] = [
  { id: "fridge", name: "Kühlschrank", kind: "fridge" },
  { id: "pantry", name: "Vorrat", kind: "pantry" },
];

function food(id: string, locationKind: FoodChoice["locationKind"] = "fridge"): FoodChoice {
  return {
    id,
    names: { de: id, en: id },
    category: "dairy",
    tile: "blue",
    locationKind,
    defaultLocationId: null,
    predictedDays: { fridge: 7 },
    kindDays: {},
    openedDays: null,
    dateKind: "best_before",
    addCount: 0,
    staple: false,
    custom: false,
    homemade: false,
  };
}

const milk = food("milk");
const cream = food("cream");
const water = food("water", "pantry");

function context() {
  let counter = 0;
  return {
    locations,
    today: "2026-12-04",
    newId: () => `cmd-${++counter}`,
    now: () => "2026-12-04T18:00:00+01:00",
  };
}

function rows(items: ReceiptItem[], events: ReceiptEvent[] = []): ReceiptRow[] {
  const ctx = context();
  return events.reduce((state, event) => receipt(state, event, ctx), receiptRows(items, ctx));
}

/** The commands Add sends, as short strings. */
function added(state: ReceiptRow[]): string[] {
  return commitReceipt(state, context()).send.map((c) =>
    c.type === "add"
      ? `add ${c.food_id}×${c.units} ${c.location_id}`
      : c.type === "link_receipt_text"
        ? `link ${c.text}=${c.food_id ?? "not food"}`
        : c.type,
  );
}

const milkLine: ReceiptItem = {
  text: "H-MILCH",
  units: 2,
  match: { kind: "known", food: milk },
};
const creamLine: ReceiptItem = {
  text: "SAHNE",
  units: 1,
  match: { kind: "suggested", food: cream },
};
const waterLine: ReceiptItem = { text: "NATURELLE", units: 2, match: { kind: "unknown" } };
const bagLine: ReceiptItem = { text: "TRAGETASCHE", units: 1, match: { kind: "not_food" } };

describe("receipt review list", () => {
  it("checks every line with a food and leaves the others out", () => {
    const state = rows([milkLine, creamLine, waterLine, bagLine]);

    expect(state.map((row) => [row.text, row.linked, row.line.kind])).toEqual([
      ["H-MILCH", "milk", "food"],
      ["SAHNE", null, "food"],
      ["NATURELLE", null, "needs_food"],
      ["TRAGETASCHE", "not_food", "not_food"],
    ]);
    expect(state[0]?.line).toMatchObject({ checked: true, suggested: false, draft: { units: 2 } });
    expect(state[1]?.line).toMatchObject({ checked: true, suggested: true });
    expect(added(state)).toEqual(["add milk×2 fridge", "add cream×1 fridge", "link SAHNE=cream"]);
  });

  it("adds nothing for an unchecked line and does not remember its suggestion", () => {
    const state = rows([milkLine, creamLine], [{ type: "toggle", index: 1 }]);

    expect(added(state)).toEqual(["add milk×2 fridge"]);
  });

  it("checks a line once it gets a food and remembers the food", () => {
    const state = rows([waterLine], [{ type: "pick", index: 0, food: water }]);

    expect(state[0]?.line).toMatchObject({ kind: "food", checked: true, suggested: false });
    expect(added(state)).toEqual(["add water×2 pantry", "link NATURELLE=water"]);
  });

  it("gives every line with the same text the picked food and links the text once", () => {
    const twice: ReceiptItem = { ...creamLine, units: 3 };
    const state = rows([creamLine, milkLine, twice], [{ type: "pick", index: 0, food: milk }]);

    expect(added(state)).toEqual([
      "add milk×1 fridge",
      "add milk×2 fridge",
      "add milk×3 fridge",
      "link SAHNE=milk",
    ]);
  });

  it("does not link a line again to the food it is linked to", () => {
    const state = rows([milkLine], [{ type: "pick", index: 0, food: milk }]);

    expect(added(state)).toEqual(["add milk×2 fridge"]);
  });

  it("keeps the edits of a line to itself", () => {
    const state = rows(
      [milkLine, milkLine],
      [
        { type: "set_units", index: 1, units: 5 },
        { type: "set_location", index: 1, location: locations[1] as Location },
      ],
    );

    expect(added(state)).toEqual(["add milk×2 fridge", "add milk×5 pantry"]);
  });

  it("leaves out and remembers every line with the text marked as not food", () => {
    const state = rows([creamLine, milkLine, creamLine], [{ type: "not_food", index: 2 }]);

    expect(state.map((row) => row.line.kind)).toEqual(["not_food", "food", "not_food"]);
    expect(added(state)).toEqual(["add milk×2 fridge", "link SAHNE=not food"]);
  });

  it("does not link a line again as not food", () => {
    expect(added(rows([bagLine]))).toEqual([]);
  });

  it("takes a not food line back as a line that needs a food", () => {
    const state = rows([bagLine], [{ type: "is_food", index: 0 }]);

    expect(state[0]?.line).toEqual({ kind: "needs_food", units: 1 });
    expect(added(state)).toEqual([]);
    expect(
      added(
        rows(
          [bagLine],
          [
            { type: "is_food", index: 0 },
            { type: "pick", index: 0, food: water },
          ],
        ),
      ),
    ).toEqual(["add water×1 pantry", "link TRAGETASCHE=water"]);
  });

  it("does not check a line without a food", () => {
    const state = rows(
      [waterLine, bagLine],
      [
        { type: "toggle", index: 0 },
        { type: "toggle", index: 1 },
      ],
    );

    expect(state.map((row) => row.line.kind)).toEqual(["needs_food", "not_food"]);
    expect(added(state)).toEqual([]);
  });
});
