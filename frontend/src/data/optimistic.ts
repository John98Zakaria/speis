import { apply, type Lot, type LotCommand, type LotKey, lotId, touchedKeys } from "./apply";
import { shoppingId } from "./map";
import type { ApiShoppingEntry, ApiStock, Command } from "./speis";

/** The lots and shopping entries a command changed, as they were before it. Undo restores them. */
export type Snapshot = {
  lots: [LotKey, Lot | null][];
  shopping: [string, ApiShoppingEntry | null][];
};

export type FoodFacts = { staple: boolean; predictedDays: Record<string, number> };

export type OptimisticContext = {
  actor: string;
  foods: ReadonlyMap<string, FoodFacts>;
  snapshots: ReadonlyMap<string, Snapshot>;
};

const LOT_COMMANDS = new Set<Command["type"]>([
  "add",
  "use_up",
  "discard",
  "gone",
  "set_level",
  "open",
  "freeze",
  "move",
  "set_expiry",
  "confirm",
  "set_variant",
]);

function isLotCommand(command: Command): command is LotCommand {
  return LOT_COMMANDS.has(command.type);
}

type ShoppingKey = { food_id?: string | null; text?: string | null };

function shoppingKeys(command: Command): ShoppingKey[] {
  switch (command.type) {
    case "add":
      return [{ food_id: command.food_id }];
    case "use_up":
    case "discard":
    case "gone":
      return [{ food_id: command.lot.food_id }];
    case "shopping_add":
    case "shopping_check":
    case "shopping_set_quantity":
    case "shopping_remove":
      return [{ food_id: command.food_id, text: command.text?.trim() }];
    default:
      return [];
  }
}

export function snapshot(stock: ApiStock, command: Command): Snapshot {
  const lots = new Map(stock.lots.map((lot) => [lotId(lot), lot]));
  const entries = new Map(stock.shopping.map((entry) => [shoppingId(entry), entry]));
  return {
    lots: isLotCommand(command)
      ? touchedKeys(command).map((key) => [key, lots.get(lotId(key)) ?? null])
      : [],
    shopping: shoppingKeys(command).map((key) => {
      const id = shoppingId(key);
      return [id, entries.get(id) ?? null];
    }),
  };
}

function restore(stock: ApiStock, saved: Snapshot): ApiStock {
  const lots = new Map(stock.lots.map((lot) => [lotId(lot), lot]));
  for (const [key, lot] of saved.lots) {
    if (lot) lots.set(lotId(key), lot);
    else lots.delete(lotId(key));
  }
  const entries = new Map(stock.shopping.map((entry) => [shoppingId(entry), entry]));
  for (const [id, entry] of saved.shopping) {
    if (entry) entries.set(id, entry);
    else entries.delete(id);
  }
  return { lots: [...lots.values()], shopping: [...entries.values()] };
}

function setEntry(
  shopping: readonly ApiShoppingEntry[],
  id: string,
  change: (entry: ApiShoppingEntry | undefined) => ApiShoppingEntry | null,
): ApiShoppingEntry[] {
  const existing = shopping.find((entry) => shoppingId(entry) === id);
  const next = change(existing);
  const rest = shopping.filter((entry) => shoppingId(entry) !== id);
  return next ? [...rest, next] : rest;
}

function shopping(stock: ApiStock, command: Command, actor: string): ApiShoppingEntry[] {
  switch (command.type) {
    case "add": {
      const units = command.units ?? 1;
      return setEntry(stock.shopping, shoppingId({ food_id: command.food_id }), (entry) =>
        entry && entry.quantity > units ? { ...entry, quantity: entry.quantity - units } : null,
      );
    }
    case "shopping_add": {
      const text = command.text?.trim() ?? null;
      return setEntry(stock.shopping, shoppingId({ food_id: command.food_id, text }), (entry) =>
        entry
          ? {
              ...entry,
              quantity: entry.quantity + (command.quantity ?? 1),
              checked_at: null,
              checked_by: null,
            }
          : {
              id: command.id,
              food_id: command.food_id ?? null,
              text,
              quantity: command.quantity ?? 1,
              auto: false,
              added_by: actor,
              added_at: command.occurred_at,
              checked_at: null,
              checked_by: null,
            },
      );
    }
    case "shopping_check":
      return setEntry(
        stock.shopping,
        shoppingId({ food_id: command.food_id, text: command.text?.trim() }),
        (entry) =>
          entry
            ? command.checked === false
              ? { ...entry, checked_at: null, checked_by: null }
              : { ...entry, checked_at: command.occurred_at, checked_by: actor }
            : null,
      );
    case "shopping_set_quantity":
      return setEntry(
        stock.shopping,
        shoppingId({ food_id: command.food_id, text: command.text?.trim() }),
        (entry) => (entry ? { ...entry, quantity: command.quantity } : null),
      );
    case "shopping_remove":
      return setEntry(
        stock.shopping,
        shoppingId({ food_id: command.food_id, text: command.text?.trim() }),
        () => null,
      );
    default:
      return [...stock.shopping];
  }
}

/** The server's effects of one command, applied on the phone before the server has seen it. */
export function applyCommand(
  stock: ApiStock,
  command: Command,
  context: OptimisticContext,
): ApiStock {
  if (command.type === "undo") {
    const saved = context.snapshots.get(command.event_id);
    return saved ? restore(stock, saved) : stock;
  }
  if (!isLotCommand(command))
    return { lots: stock.lots, shopping: shopping(stock, command, context.actor) };

  const needsReview =
    command.type === "add" &&
    command.expires_on === null &&
    context.foods.get(command.food_id)?.predictedDays[command.location_id] === undefined;
  const lots = apply(stock.lots, command, context.actor, needsReview).stock;
  let entries = shopping(stock, command, context.actor);

  if (command.type === "use_up" || command.type === "discard" || command.type === "gone") {
    const foodId = command.lot.food_id;
    const wasThere = stock.lots.some((lot) => lotId(lot) === lotId(command.lot));
    const left = lots.some((lot) => lot.food_id === foodId);
    const staple = context.foods.get(foodId)?.staple ?? true;
    const listed = entries.some((entry) => entry.food_id === foodId);
    if (wasThere && !left && staple && !listed) {
      entries = [
        ...entries,
        {
          id: command.id,
          food_id: foodId,
          text: null,
          quantity: 1,
          auto: true,
          added_by: null,
          added_at: command.occurred_at,
          checked_at: null,
          checked_by: null,
        },
      ];
    }
  }
  return { lots, shopping: entries };
}

export function applyAll(
  stock: ApiStock,
  commands: readonly Command[],
  context: OptimisticContext,
): ApiStock {
  return commands.reduce((current, command) => applyCommand(current, command, context), stock);
}
