import { describe, expect, it } from "vitest";
import type { Location, StockItem } from "../ui/model";
import { createMemoryData } from "./memory";
import { SEED_FOODS } from "./seed";
import { applyStock } from "./stock";

const today = "2026-12-04";
const fridge: Location = { id: "fridge", name: "Kühlschrank", kind: "fridge" };
const freezer: Location = { id: "freezer", name: "Gefrierschrank", kind: "freezer" };
const milk = SEED_FOODS.find((f) => f.id === "milk");
if (!milk) throw new Error("seed has milk");
const context = { today, by: null };

function add(id: string, expiresOn: string | null, units = 1, location = fridge) {
  return {
    type: "add" as const,
    id,
    food: milk as NonNullable<typeof milk>,
    location,
    expiresOn,
    dateKind: "best_before" as const,
    units,
    barcode: null,
    shoppingItemId: null,
  };
}

function only(items: StockItem[]): StockItem {
  expect(items).toHaveLength(1);
  return items[0] as StockItem;
}

describe("applyStock", () => {
  it("adds a lot and merges a second add with the same expiry into it", () => {
    const once = applyStock([], add("a", "2026-12-11"), context);
    const twice = applyStock(once, add("b", "2026-12-11", 2), context);
    expect(only(twice).units).toBe(3);
    expect(applyStock(twice, add("c", "2026-12-12"), context)).toHaveLength(2);
  });

  it("removes one unit when eaten and the lot with the last unit", () => {
    const stock = applyStock([], add("a", "2026-12-11", 2), context);
    const lot = only(stock);
    const one = applyStock(
      stock,
      { type: "use_up", id: "u", item: lot, how: "eaten", units: 1 },
      context,
    );
    expect(only(one).units).toBe(1);
    const none = applyStock(
      one,
      { type: "use_up", id: "v", item: lot, how: "discarded", units: 1 },
      context,
    );
    expect(none).toEqual([]);
  });

  it("ignores a command for a lot that is already gone", () => {
    const lot = only(applyStock([], add("a", null), context));
    expect(applyStock([], { type: "open", id: "o", item: lot }, context)).toEqual([]);
  });

  it("merges a frozen lot into a lot already in the freezer with that date", () => {
    const stock = [
      ...applyStock([], add("a", "2027-03-01"), context),
      ...applyStock([], add("b", "2027-03-01", 1, freezer), context),
    ];
    const fridgeLot = stock.find((item) => item.location.id === "fridge") as StockItem;
    const frozen = applyStock(
      stock,
      { type: "freeze", id: "f", item: fridgeLot, to: freezer, expiresOn: "2027-03-01" },
      context,
    );
    expect(only(frozen)).toMatchObject({ location: freezer, units: 2 });
  });

  it("marks a lot opened once and keeps the first opening date", () => {
    const lot = only(applyStock([], add("a", null), context));
    const opened = applyStock([lot], { type: "open", id: "o", item: lot }, context);
    const later = applyStock(
      opened,
      { type: "open", id: "p", item: lot },
      { ...context, today: "2026-12-06" },
    );
    expect(only(later).openedOn).toBe(today);
  });
});

describe("memory data", () => {
  it("undoes one add of a session without touching a later add to the same lot", async () => {
    const data = createMemoryData({ latencyMs: 0 });
    const location = (await data.household("h-home")).locations[0] as Location;
    const before = (await data.stock("h-home")).length;
    await data.send("h-home", { ...add("first", "2027-01-01"), location });
    await data.send("h-home", { ...add("second", "2027-01-01"), location });
    await data.send("h-home", { type: "undo", id: "u", commandId: "first" });
    const stock = await data.stock("h-home");
    expect(stock).toHaveLength(before + 1);
    expect(stock.find((item) => item.expiresOn === "2027-01-01")?.units).toBe(1);
  });

  it("puts a food on the shopping list when its last unit is eaten, and undo takes it off", async () => {
    const data = createMemoryData({ latencyMs: 0 });
    const chicken = (await data.stock("h-home")).find((item) => item.foodId === "chicken");
    if (!chicken) throw new Error("seed has chicken");
    const eat = { type: "use_up", id: "eat", item: chicken, how: "eaten", units: 1 } as const;
    await data.send("h-home", eat);
    expect((await data.shopping("h-home")).map((item) => item.foodId)).toContain("chicken");
    await data.send("h-home", { type: "undo", id: "u", commandId: "eat" });
    expect((await data.shopping("h-home")).map((item) => item.foodId)).not.toContain("chicken");
    expect((await data.stock("h-home")).some((item) => item.id === chicken.id)).toBe(true);
  });

  it("links a suggested barcode on add so the next scan is known", async () => {
    const data = createMemoryData({ latencyMs: 0 });
    const first = await data.resolveBarcode("h-home", "4012345678901");
    expect(first.kind).toBe("suggested");
    if (first.kind !== "suggested") return;
    const location = (await data.household("h-home")).locations[0] as Location;
    await data.send("h-home", {
      ...add("a", null),
      food: first.food,
      location,
      barcode: first.barcode,
    });
    expect((await data.resolveBarcode("h-home", "4012345678901")).kind).toBe("known");
  });
});
