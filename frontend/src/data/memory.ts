import {
  addDays,
  type FoodChoice,
  type HistoryEntry,
  type HistoryKind,
  type Household,
  type MemberRef,
  type ShoppingItem,
  type StockItem,
  shortLabel,
  todayIso,
} from "../ui/model";
import { SEED_BARCODES, SEED_FOODS, SEED_ME, seedHouseholds } from "./seed";
import type { SpeisData } from "./speis";
import { applyStock, type StockCommand } from "./stock";

type HouseholdState = {
  household: Household;
  stock: StockItem[];
  shopping: ShoppingItem[];
  foods: FoodChoice[];
  barcodes: Map<string, string>;
  history: (HistoryEntry & { foodId: string; commandId: string })[];
  undo: Map<string, () => void>;
};

const HISTORY_KIND: Record<Exclude<StockCommand["type"], "undo">, HistoryKind> = {
  add: "added",
  use_up: "used_up",
  freeze: "frozen",
  open: "opened",
  set_level: "level_set",
  set_expiry: "expiry_set",
  confirm: "confirmed",
};

function seedHistory(state: HouseholdState) {
  for (const item of state.stock) {
    const base = { foodId: item.foodId, commandId: "", location: item.location.name, level: null };
    state.history.push({
      ...base,
      id: `${item.id}-added`,
      kind: "added",
      on: item.addedOn,
      by: item.addedBy,
    });
    if (item.openedOn) {
      state.history.push({
        ...base,
        id: `${item.id}-opened`,
        kind: "opened",
        on: item.openedOn,
        by: item.addedBy,
      });
    }
  }
}

/** A complete household in memory, seeded with a German household, for clicking through the UI. */
export function createMemoryData(options: { latencyMs?: number } = {}): SpeisData {
  const latency = options.latencyMs ?? 120;
  const today = todayIso();
  const me = structuredClone(SEED_ME);
  const households = new Map<string, HouseholdState>();
  for (const seed of seedHouseholds(today)) {
    const state: HouseholdState = {
      ...seed,
      foods: structuredClone(SEED_FOODS),
      barcodes: new Map(
        Object.entries(SEED_BARCODES).flatMap(([code, entry]) =>
          entry?.known ? [[code, entry.foodId]] : [],
        ),
      ),
      history: [],
      undo: new Map(),
    };
    seedHistory(state);
    households.set(seed.household.id, state);
  }

  const settle = <T>(value: () => T): Promise<T> =>
    new Promise((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(structuredClone(value()));
        } catch (error) {
          reject(error);
        }
      }, latency),
    );

  const state = (householdId: string): HouseholdState => {
    const found = households.get(householdId);
    if (!found) throw new Error(`household ${householdId} not found`);
    return found;
  };

  const you = (s: HouseholdState): MemberRef | null =>
    s.household.members.find((member) => member.isYou) ?? null;

  const food = (s: HouseholdState, foodId: string): FoodChoice => {
    const found = s.foods.find((f) => f.id === foodId);
    if (!found) throw new Error(`food ${foodId} not found`);
    return found;
  };

  function record(s: HouseholdState, command: Exclude<StockCommand, { type: "undo" }>) {
    const foodId = command.type === "add" ? command.food.id : command.item.foodId;
    const kind =
      command.type === "use_up" && command.how === "discarded"
        ? "discarded"
        : HISTORY_KIND[command.type];
    s.history.push({
      id: `h-${command.id}`,
      commandId: command.id,
      foodId,
      kind,
      on: today,
      by: you(s),
      location:
        command.type === "freeze"
          ? command.to.name
          : (command.type === "add" ? command.location : command.item.location).name,
      level: command.type === "set_level" ? command.level : null,
    });
  }

  function countStats(s: HouseholdState, command: StockCommand, sign: 1 | -1) {
    const stats = s.household.thisMonth;
    if (command.type === "use_up" && command.how === "eaten") stats.eaten += sign;
    if (command.type === "use_up" && command.how === "discarded") stats.discarded += sign;
    if (command.type === "freeze") stats.frozen += sign;
  }

  function restockIfGone(s: HouseholdState, foodId: string) {
    const stillThere = s.stock.some((item) => item.foodId === foodId);
    const listed = s.shopping.some((item) => item.foodId === foodId);
    if (stillThere || listed) return null;
    const entry: ShoppingItem = {
      id: `s-auto-${foodId}-${s.shopping.length}`,
      name: food(s, foodId).names[me.language],
      foodId,
      units: 1,
      source: "auto",
      addedBy: null,
      checked: false,
    };
    s.shopping.push(entry);
    return entry.id;
  }

  function send(s: HouseholdState, command: StockCommand) {
    if (command.type === "undo") {
      s.undo.get(command.commandId)?.();
      s.undo.delete(command.commandId);
      s.history = s.history.filter((entry) => entry.commandId !== command.commandId);
      return;
    }
    if (s.undo.has(command.id)) return;
    const before = structuredClone(s.stock);
    const shoppingBefore = structuredClone(s.shopping);
    s.stock = applyStock(s.stock, command, { today, by: you(s) });
    record(s, command);
    countStats(s, command, 1);

    if (command.type === "add") {
      const f = food(s, command.food.id);
      f.addCount += 1;
      if (command.barcode) s.barcodes.set(command.barcode, f.id);
      if (command.shoppingItemId) {
        s.shopping = s.shopping.filter((item) => item.id !== command.shoppingItemId);
      }
      const removed = shoppingBefore.find((item) => item.id === command.shoppingItemId);
      s.undo.set(command.id, () => {
        const lot = s.stock.find(
          (item) =>
            item.foodId === command.food.id &&
            item.location.id === command.location.id &&
            item.expiresOn === command.expiresOn,
        );
        if (lot) {
          s.stock = applyStock(
            s.stock,
            { type: "use_up", id: "", item: lot, how: "eaten", units: command.units },
            { today, by: null },
          );
        }
        f.addCount -= 1;
        if (removed) s.shopping.push(removed);
      });
      return;
    }

    const lotJson = (lots: StockItem[], id: string) =>
      JSON.stringify(lots.find((item) => item.id === id) ?? null);
    const changed = new Set(
      [...before, ...s.stock]
        .map((item) => item.id)
        .filter((id) => lotJson(before, id) !== lotJson(s.stock, id)),
    );
    const autoListed = command.type === "use_up" ? restockIfGone(s, command.item.foodId) : null;
    s.undo.set(command.id, () => {
      s.stock = [
        ...s.stock.filter((item) => !changed.has(item.id)),
        ...before.filter((item) => changed.has(item.id)),
      ];
      if (autoListed) s.shopping = s.shopping.filter((item) => item.id !== autoListed);
      countStats(s, command, -1);
    });
  }

  return {
    me: () => settle(() => me),
    household: (householdId) => settle(() => state(householdId).household),
    stock: (householdId) => settle(() => state(householdId).stock),
    foods: (householdId) =>
      settle(() => [...state(householdId).foods].sort((a, b) => b.addCount - a.addCount)),
    history: (householdId, foodId) =>
      settle(() =>
        state(householdId)
          .history.filter((entry) => entry.foodId === foodId)
          .sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0))
          .map(({ foodId: _, commandId: __, ...entry }) => entry),
      ),
    shopping: (householdId) => settle(() => state(householdId).shopping),
    resolveBarcode: (householdId, barcode) =>
      settle(() => {
        const s = state(householdId);
        const linked = s.barcodes.get(barcode);
        const seed = SEED_BARCODES[barcode];
        const productName = seed?.productName ?? null;
        if (linked) return { kind: "known", barcode, food: food(s, linked), productName };
        if (seed) return { kind: "suggested", barcode, food: food(s, seed.foodId), productName };
        return { kind: "unknown", barcode, productName: null };
      }),
    invite: (householdId) =>
      settle(() => {
        const code = `SPEIS-${shortLabel(state(householdId).household.name).toUpperCase()}7Q`;
        return {
          code,
          url: `${location.origin}/invite/${code.toLowerCase()}`,
          expiresOn: addDays(today, 7),
        };
      }),

    send: (householdId, command) => settle(() => send(state(householdId), command)),
    createFood: (householdId, input) =>
      settle(() => {
        const s = state(householdId);
        const created: FoodChoice = {
          id: input.id,
          names: { de: input.name, en: input.name },
          category: input.category,
          tile: "grey",
          locationKind: input.locationKind,
          shelfLifeDays: {},
          dateKind: "best_before",
          addCount: 0,
        };
        if (!s.foods.some((f) => f.id === input.id)) s.foods.push(created);
        return created;
      }),
    addShoppingItem: (householdId, item) =>
      settle(() => {
        const s = state(householdId);
        if (s.shopping.some((entry) => entry.id === item.id)) return;
        const match = s.foods.find(
          (f) =>
            f.names.de.toLowerCase() === item.name.trim().toLowerCase() ||
            f.names.en.toLowerCase() === item.name.trim().toLowerCase(),
        );
        s.shopping.push({
          id: item.id,
          name: item.name.trim(),
          foodId: match?.id ?? null,
          units: 1,
          source: "manual",
          addedBy: you(s),
          checked: false,
        });
      }),
    setShoppingChecked: (householdId, itemId, checked) =>
      settle(() => {
        const s = state(householdId);
        s.shopping = s.shopping.map((item) => (item.id === itemId ? { ...item, checked } : item));
      }),
    setLanguage: (language) =>
      settle(() => {
        me.language = language;
      }),
    signOut: () => settle(() => undefined),
  };
}
