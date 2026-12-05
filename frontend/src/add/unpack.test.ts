import { describe, expect, it } from "vitest";
import { SEED_FOODS } from "../data/seed";
import type { FoodChoice, Location } from "../ui/model";
import {
  addedCount,
  initialUnpack,
  type UnpackEvent,
  type UnpackState,
  type UnpackStep,
  unpack,
} from "./unpack";

const locations: Location[] = [
  { id: "fridge", name: "Kühlschrank", kind: "fridge" },
  { id: "freezer", name: "Gefrierschrank", kind: "freezer" },
  { id: "pantry", name: "Vorrat", kind: "pantry" },
];

function food(id: string): FoodChoice {
  const found = SEED_FOODS.find((f) => f.id === id);
  if (!found) throw new Error(id);
  return found;
}

function run(
  events: UnpackEvent[],
  from: UnpackState = initialUnpack,
): UnpackStep & { sent: string[] } {
  let counter = 0;
  const context = { locations, today: "2026-12-04", newId: () => `cmd-${++counter}` };
  let step: UnpackStep = { state: from, send: [], bumped: false };
  const sent: string[] = [];
  for (const event of events) {
    step = unpack(step.state, event, context);
    sent.push(...step.send.map((c) => `${c.food.id}×${c.units}`));
  }
  return { ...step, sent };
}

const cream = food("cream");
const milk = food("milk");

describe("unpack session", () => {
  it("fills the sheet from a scan with the usual location, predicted date and date kind", () => {
    const { state } = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: { kind: "suggested", barcode: "1", food: cream, productName: "Schlagsahne 30 %" },
      },
    ]);
    expect(state.sheet).toMatchObject({
      kind: "draft",
      draft: {
        food: { id: "cream" },
        location: { id: "fridge" },
        expiresOn: "2026-12-11",
        dateKind: "use_by",
        productName: "Schlagsahne 30 %",
        units: 1,
      },
    });
  });

  it("counts a second scan of the same code as one more unit", () => {
    const step = run([
      { type: "read", barcode: "1" },
      { type: "resolved", result: { kind: "known", barcode: "1", food: cream, productName: null } },
      { type: "read", barcode: "1" },
      { type: "read", barcode: "1" },
    ]);
    expect(step.bumped).toBe(true);
    expect(step.state.sheet).toMatchObject({ draft: { units: 3 } });
    expect(step.sent).toEqual([]);
  });

  it("saves the open item when the next package is scanned", () => {
    const { state, sent } = run([
      { type: "read", barcode: "1" },
      { type: "resolved", result: { kind: "known", barcode: "1", food: cream, productName: null } },
      { type: "read", barcode: "2" },
    ]);
    expect(sent).toEqual(["cream×1"]);
    expect(state.sheet).toEqual({ kind: "resolving", barcode: "2" });
    expect(addedCount(state.session)).toBe(1);
  });

  it("adds and clears on Add & scan next, and undo takes the item out of the count", () => {
    const { state, sent } = run([
      { type: "pick", food: milk },
      { type: "set_units", units: 2 },
      { type: "commit" },
      { type: "undo", commandId: "cmd-1" },
    ]);
    expect(sent).toEqual(["milk×2"]);
    expect(state.sheet).toEqual({ kind: "empty" });
    expect(state.session).toHaveLength(1);
    expect(addedCount(state.session)).toBe(0);
  });

  it("keeps the barcode when the user picks another food for an unknown code", () => {
    const { state } = run([
      { type: "read", barcode: "9" },
      { type: "resolved", result: { kind: "unknown", barcode: "9", productName: null } },
      { type: "pick", food: milk },
    ]);
    expect(state.sheet).toMatchObject({
      kind: "draft",
      draft: { food: { id: "milk" }, barcode: "9" },
    });
  });

  it("re-predicts the date for another location until the user sets one", () => {
    const moved = run([
      { type: "pick", food: milk },
      { type: "set_location", location: locations[1] as Location },
    ]);
    expect(moved.state.sheet).toMatchObject({ draft: { expiresOn: "2027-03-04" } });
    const kept = run([
      { type: "pick", food: milk },
      { type: "set_expiry", expiresOn: "2026-12-07", dateKind: "best_before" },
      { type: "set_location", location: locations[1] as Location },
    ]);
    expect(kept.state.sheet).toMatchObject({ draft: { expiresOn: "2026-12-07" } });
  });

  it("adds a shopping list food in one tap without touching the open sheet", () => {
    const { state, sent } = run([
      { type: "pick", food: cream },
      { type: "quick_add", food: milk, units: 2, shoppingItemId: "s-1" },
    ]);
    expect(sent).toEqual(["milk×2"]);
    expect(state.session[0]?.command.shoppingItemId).toBe("s-1");
    expect(state.sheet).toMatchObject({ draft: { food: { id: "cream" } } });
  });

  it("ignores a late lookup for a code that is no longer on the sheet", () => {
    const { state } = run([
      { type: "read", barcode: "1" },
      { type: "pick", food: milk },
      { type: "resolved", result: { kind: "known", barcode: "1", food: cream, productName: null } },
    ]);
    expect(state.sheet).toMatchObject({ draft: { food: { id: "milk" } } });
  });
});
