import { describe, expect, it } from "vitest";
import type { Command } from "../data/speis";
import type { FoodChoice, Location, ShoppingItem } from "../ui/model";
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

function food(
  id: string,
  de: string,
  dateKind: FoodChoice["dateKind"],
  predictedDays: Record<string, number>,
): FoodChoice {
  return {
    id,
    names: { de, en: de },
    short: { de: "Xx", en: "Xx" },
    category: "dairy",
    tile: "blue",
    locationKind: "fridge",
    defaultLocationId: null,
    predictedDays,
    kindDays: {},
    openedDays: null,
    dateKind,
    addCount: 0,
    staple: true,
    custom: false,
    homemade: false,
    variants: [],
  };
}

function listed(name: string, foodId: string | null, units = 1): ShoppingItem {
  return {
    id: foodId ? `food:${foodId}` : `text:${name.toLowerCase()}`,
    name,
    foodId,
    text: foodId ? null : name,
    units,
    source: "manual",
    addedBy: null,
    checked: false,
  };
}

function run(
  events: UnpackEvent[],
  from: UnpackState = initialUnpack,
): UnpackStep & { sent: string[] } {
  let counter = 0;
  const context = {
    locations,
    today: "2026-12-04",
    newId: () => `cmd-${++counter}`,
    now: () => "2026-12-04T18:00:00+01:00",
  };
  let step: UnpackStep = { state: from, send: [], bumped: false };
  const sent: string[] = [];
  for (const event of events) {
    step = unpack(step.state, event, context);
    sent.push(
      ...step.send.map((c) =>
        c.type === "add"
          ? `${c.food_id}×${c.units}${c.variant ? ` ${c.variant}` : ""}`
          : `${c.type}:${"food_id" in c && c.food_id ? c.food_id : "text" in c ? c.text : ""}${"variant" in c && c.variant ? ` ${c.variant}` : ""}`,
      ),
    );
  }
  return { ...step, sent };
}

const cream = food("cream", "Sahne", "use_by", { fridge: 7, freezer: 90 });
const milk = food("milk", "Milch", "best_before", { fridge: 7, freezer: 90 });

describe("unpack session", () => {
  it("fills the sheet from a scan with the usual location, predicted date and date kind", () => {
    const { state } = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: {
          kind: "suggested",
          barcode: "1",
          food: cream,
          variant: null,
          productName: "Schlagsahne 30 %",
        },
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
      {
        type: "resolved",
        result: { kind: "suggested", barcode: "1", food: cream, variant: null, productName: null },
      },
      { type: "read", barcode: "1" },
      { type: "read", barcode: "1" },
    ]);
    expect(step.bumped).toBe(true);
    expect(step.state.sheet).toMatchObject({ draft: { units: 3 } });
    expect(step.sent).toEqual([]);
  });

  it("adds a known package at once with an estimated date, and counts its repeats", () => {
    const step = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: { kind: "known", barcode: "1", food: cream, variant: null, productName: null },
      },
      { type: "read", barcode: "1" },
    ]);
    expect(step.state.sheet).toEqual({ kind: "empty" });
    expect(step.sent).toEqual(["cream×1", "cream×1"]);
    expect(step.state.session).toHaveLength(1);
    expect(step.state.session[0]).toMatchObject({
      units: 2,
      expiresOn: "2026-12-11",
      estimated: true,
      commands: ["cmd-1", "cmd-2"],
    });
  });

  it("remembers which adds were on the shopping list", () => {
    let counter = 0;
    const context = {
      locations,
      today: "2026-12-04",
      newId: () => `cmd-${++counter}`,
      now: () => "2026-12-04T18:00:00+01:00",
      listedFoodIds: new Set([milk.id]),
    };
    const listed = unpack(initialUnpack, { type: "add_now", food: milk, units: 1 }, context);
    const other = unpack(listed.state, { type: "add_now", food: cream, units: 1 }, context);
    expect(other.state.session.map((e) => e.fromList)).toEqual([true, false]);
  });

  it("marks an add estimated until someone sets a real date", () => {
    let counter = 0;
    const context = {
      locations,
      today: "2026-12-04",
      newId: () => `cmd-${++counter}`,
      now: () => "2026-12-04T18:00:00+01:00",
    };
    const estimate = unpack(
      unpack(initialUnpack, { type: "pick", food: milk }, context).state,
      { type: "commit" },
      context,
    );
    expect(estimate.send[0]).toMatchObject({ expires_on: "2026-12-11", estimated: true });
    const typed = run([
      { type: "pick", food: milk },
      { type: "set_expiry", expiresOn: "2026-12-20", dateKind: "best_before" },
      { type: "commit" },
    ]);
    expect(typed.state.session[0]).toMatchObject({ expiresOn: "2026-12-20", estimated: false });
  });

  it("sets a real date for an added row by moving its lot", () => {
    let counter = 0;
    const context = {
      locations,
      today: "2026-12-04",
      newId: () => `cmd-${++counter}`,
      now: () => "2026-12-04T18:00:00+01:00",
    };
    const added = unpack(initialUnpack, { type: "add_now", food: milk, units: 1 }, context).state;
    const step = unpack(
      added,
      { type: "set_date", entryId: "cmd-1", expiresOn: "2026-12-09", dateKind: "use_by" },
      context,
    );
    expect(step.send).toEqual([
      expect.objectContaining({
        type: "set_expiry",
        lot: { food_id: "milk", location_id: "fridge", expires_on: "2026-12-11", variant: null },
        expires_on: "2026-12-09",
        date_kind: "use_by",
      }),
    ]);
    expect(step.state.session[0]).toMatchObject({
      expiresOn: "2026-12-09",
      estimated: false,
      commands: ["cmd-1", "cmd-2"],
    });
  });

  it("sends what an add depends on first, and closes the unknown code", () => {
    const create: Command = {
      type: "create_food",
      id: "food-1",
      occurred_at: "2026-12-04T18:00:00+01:00",
      name: "Feldsalat",
      category: "vegetables",
      location_kind: "fridge",
    };
    const { sent, state } = run([
      { type: "read", barcode: "9" },
      { type: "resolved", result: { kind: "unknown", barcode: "9", productName: null } },
      {
        type: "add_now",
        food: milk,
        units: 1,
        barcode: "9",
        before: [create],
      },
    ]);
    expect(sent).toEqual(["create_food:", "milk×1", "link_barcode:milk"]);
    expect(state.sheet).toEqual({ kind: "empty" });
  });

  it("saves the open item when the next package is scanned", () => {
    const { state, sent } = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: { kind: "suggested", barcode: "1", food: cream, variant: null, productName: null },
      },
      { type: "read", barcode: "2" },
    ]);
    expect(sent).toEqual(["cream×1", "link_barcode:cream"]);
    expect(state.sheet).toEqual({ kind: "resolving", barcode: "2" });
    expect(addedCount(state.session)).toBe(1);
  });

  it("adds and clears on Add & scan next, and undo takes the item out of the count", () => {
    const { state, sent } = run([
      { type: "pick", food: milk },
      { type: "set_units", units: 2 },
      { type: "commit" },
      { type: "undo", entryId: "cmd-1" },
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
      { type: "quick_add", food: milk, shoppingItem: listed("Milch", "milk", 2) },
    ]);
    expect(sent).toEqual(["milk×2"]);
    expect(state.session[0]?.food.id).toBe("milk");
    expect(state.sheet).toMatchObject({ draft: { food: { id: "cream" } } });
  });

  it("takes a typed list entry off the list when its food is added, and undo puts it back", () => {
    const { sent, state } = run([
      { type: "pick", food: milk, shoppingItem: listed("Milch vom Bauern", null) },
      { type: "commit" },
    ]);
    expect(sent).toEqual(["milk×1", "shopping_remove:Milch vom Bauern"]);
    expect(state.session[0]).toMatchObject({ id: "cmd-1", commands: ["cmd-1", "cmd-2"] });
  });

  it("links a scanned code to the chosen food unless the server already knows it", () => {
    const suggested = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: { kind: "suggested", barcode: "1", food: cream, variant: null, productName: null },
      },
      { type: "commit" },
    ]);
    expect(suggested.sent).toEqual(["cream×1", "link_barcode:cream"]);
    const known = run([
      { type: "read", barcode: "1" },
      {
        type: "resolved",
        result: { kind: "known", barcode: "1", food: cream, variant: null, productName: null },
      },
    ]);
    expect(known.sent).toEqual(["cream×1"]);
  });

  it("adds a known code with its remembered variety, and links a changed one again", () => {
    const pudding = food("pudding", "Proteinpudding", "best_before", { fridge: 14 });
    const known = { kind: "known", barcode: "1", food: pudding, productName: null } as const;
    const remembered = run([
      { type: "read", barcode: "1" },
      { type: "resolved", result: { ...known, variant: "Schoko" } },
      { type: "read", barcode: "1" },
    ]);
    const changed = run([
      { type: "read", barcode: "2" },
      { type: "resolved", result: { ...known, barcode: "2", kind: "suggested", variant: null } },
      { type: "set_variant", variant: "  Vanille " },
      { type: "commit" },
    ]);
    const unchanged = run([
      { type: "read", barcode: "2" },
      { type: "resolved", result: { ...known, barcode: "2", kind: "suggested", variant: null } },
      { type: "set_variant", variant: "Vanille" },
      { type: "pick", food: milk },
      { type: "commit" },
    ]);

    expect(remembered.sent).toEqual(["pudding×1 Schoko", "pudding×1 Schoko"]);
    expect(remembered.state.session[0]).toMatchObject({ variant: "Schoko", units: 2 });
    expect(changed.sent).toEqual(["pudding×1 Vanille", "link_barcode:pudding Vanille"]);
    expect(unchanged.sent).toEqual(["milk×1", "link_barcode:milk"]);
  });

  it("counts a receipt's adds with the session's and undoes them one at a time", () => {
    const fromReceipt = run([
      { type: "quick_add", food: milk, shoppingItem: listed("Milch", "milk", 2) },
      { type: "quick_add", food: cream, shoppingItem: listed("Sahne", "cream", 3) },
    ]).state.session.map((entry, i) => ({ ...entry, id: `receipt-${i}` }));
    const { state, sent } = run([
      { type: "pick", food: milk },
      { type: "commit" },
      { type: "added", entries: fromReceipt },
      { type: "undo", entryId: "receipt-0" },
    ]);
    expect(sent).toEqual(["milk×1"]);
    expect(state.session.map((entry) => entry.food.id)).toEqual(["milk", "milk", "cream"]);
    expect(addedCount(state.session)).toBe(4);
  });

  it("ignores a late lookup for a code that is no longer on the sheet", () => {
    const { state } = run([
      { type: "read", barcode: "1" },
      { type: "pick", food: milk },
      {
        type: "resolved",
        result: { kind: "known", barcode: "1", food: cream, variant: null, productName: null },
      },
    ]);
    expect(state.sheet).toMatchObject({ draft: { food: { id: "milk" } } });
  });
});
