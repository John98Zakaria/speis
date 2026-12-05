import { describe, expect, it } from "vitest";
import type { Lot } from "./apply";
import { applyAll, applyCommand, type OptimisticContext, snapshot } from "./optimistic";
import type { ApiStock, Command } from "./speis";

const ANNA = "00000000-0000-4000-8000-00000000000a";
const FRIDGE = "loc-fridge";
const at = "2026-12-04T18:00:00+01:00";
const key = { food_id: "milk", location_id: FRIDGE, expires_on: "2026-12-08" };
const lot: Lot = {
  ...key,
  units: 1,
  level: "full",
  date_kind: "best_before",
  opened_on: null,
  needs_review: false,
  estimated: false,
  added_by: ANNA,
  added_at: at,
  last_confirmed_at: at,
  last_confirmed_by: ANNA,
};

function context(snapshots = new Map(), staple = true): OptimisticContext {
  return {
    actor: ANNA,
    foods: new Map([["milk", { staple, predictedDays: { [FRIDGE]: 7 } }]]),
    snapshots,
  };
}

const add: Command = {
  type: "add",
  id: "c-add",
  occurred_at: at,
  food_id: "milk",
  location_id: FRIDGE,
  expires_on: "2026-12-08",
  date_kind: "best_before",
  units: 2,
};
const eat: Command = { type: "use_up", id: "c-eat", occurred_at: at, lot: key, units: 1 };

describe("applyCommand", () => {
  it("puts the last unit of a staple on the shopping list, like the server", () => {
    const after = applyCommand({ lots: [lot], shopping: [] }, eat, context());
    expect(after.lots).toEqual([]);
    expect(after.shopping).toMatchObject([{ food_id: "milk", auto: true, quantity: 1 }]);
    expect(
      applyCommand({ lots: [lot], shopping: [] }, eat, context(new Map(), false)).shopping,
    ).toEqual([]);
  });

  it("sets the quantity of a list entry and leaves a missing entry off the list", () => {
    const listed = applyCommand(
      { lots: [], shopping: [] },
      { type: "shopping_add", id: "a", occurred_at: at, text: "Zwiebeln" },
      context(),
    );
    const set = (text: string): Command => ({
      type: "shopping_set_quantity",
      id: `q-${text}`,
      occurred_at: at,
      text,
      quantity: 3,
    });
    const after = applyAll(listed, [set("zwiebeln"), set("Brot")], context());
    expect(after.shopping).toMatchObject([{ text: "Zwiebeln", quantity: 3 }]);
  });

  it("takes an added food off the shopping list, or lowers its quantity", () => {
    const listed: ApiStock = {
      lots: [],
      shopping: [
        {
          id: "s",
          food_id: "milk",
          text: null,
          quantity: 3,
          auto: false,
          added_by: ANNA,
          added_at: at,
          checked_at: null,
          checked_by: null,
        },
      ],
    };
    expect(applyCommand(listed, add, context()).shopping).toMatchObject([{ quantity: 1 }]);
    expect(applyCommand(listed, { ...add, units: 3 }, context()).shopping).toEqual([]);
  });

  it("adds, checks and removes text entries case-insensitively", () => {
    const empty: ApiStock = { lots: [], shopping: [] };
    const added = applyAll(
      empty,
      [
        { type: "shopping_add", id: "1", occurred_at: at, text: "Kerzen" },
        { type: "shopping_add", id: "2", occurred_at: at, text: "kerzen " },
        { type: "shopping_check", id: "3", occurred_at: at, text: "KERZEN" },
      ],
      context(),
    );
    expect(added.shopping).toMatchObject([{ text: "Kerzen", quantity: 2, checked_by: ANNA }]);
    const removed = applyCommand(
      added,
      { type: "shopping_remove", id: "4", occurred_at: at, text: "kerzen" },
      context(),
    );
    expect(removed.shopping).toEqual([]);
  });

  it("undoes a command the server already has from the snapshot taken before it", () => {
    const before: ApiStock = { lots: [lot], shopping: [] };
    const saved = new Map([["c-eat", snapshot(before, eat)]]);
    const server = applyCommand(before, eat, context());
    const undone = applyCommand(
      server,
      { type: "undo", id: "u", occurred_at: at, event_id: "c-eat" },
      context(saved),
    );
    expect(undone).toEqual(before);
  });

  it("marks an add without date and without prediction for review", () => {
    const after = applyCommand(
      { lots: [], shopping: [] },
      { ...add, location_id: "loc-pantry", expires_on: null },
      context(),
    );
    expect(after.lots[0]?.needs_review).toBe(true);
  });
});
