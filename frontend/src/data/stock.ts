import type {
  DateKind,
  FoodChoice,
  IsoDate,
  Level,
  Location,
  MemberRef,
  StockItem,
} from "../ui/model";

export type StockCommand =
  | {
      type: "add";
      id: string;
      food: FoodChoice;
      location: Location;
      expiresOn: IsoDate | null;
      dateKind: DateKind;
      units: number;
      barcode: string | null;
      shoppingItemId: string | null;
    }
  | { type: "use_up"; id: string; item: StockItem; how: "eaten" | "discarded"; units: number }
  | { type: "freeze"; id: string; item: StockItem; to: Location; expiresOn: IsoDate | null }
  | { type: "open"; id: string; item: StockItem }
  | { type: "set_level"; id: string; item: StockItem; level: Level }
  | {
      type: "set_expiry";
      id: string;
      item: StockItem;
      expiresOn: IsoDate | null;
      dateKind: DateKind;
    }
  | { type: "confirm"; id: string; item: StockItem }
  | { type: "undo"; id: string; commandId: string };

export type ApplyContext = { today: IsoDate; by: MemberRef | null };

function sameKey(a: StockItem, foodId: string, locationId: string, expiresOn: IsoDate | null) {
  return a.foodId === foodId && a.location.id === locationId && a.expiresOn === expiresOn;
}

function replace(
  items: readonly StockItem[],
  id: string,
  change: (item: StockItem) => StockItem | null,
): StockItem[] {
  return items.flatMap((item) => {
    if (item.id !== id) return [item];
    const next = change(item);
    return next ? [next] : [];
  });
}

/** Moves or re-dates a lot. A lot that lands on another lot's key merges into it. */
function rekey(items: readonly StockItem[], moved: StockItem): StockItem[] {
  const rest = items.filter((item) => item.id !== moved.id);
  const target = rest.find((item) =>
    sameKey(item, moved.foodId, moved.location.id, moved.expiresOn),
  );
  if (!target) return items.map((item) => (item.id === moved.id ? moved : item));
  return rest.map((item) =>
    item.id === target.id ? { ...item, units: item.units + moved.units } : item,
  );
}

/**
 * The stock after one command. The in-memory store and the optimistic cache update share it.
 * Commands for a lot that no longer exists change nothing, like the server's apply rules.
 */
export function applyStock(
  items: readonly StockItem[],
  command: StockCommand,
  context: ApplyContext,
): StockItem[] {
  switch (command.type) {
    case "add": {
      const { food, location, expiresOn } = command;
      const existing = items.find((item) => sameKey(item, food.id, location.id, expiresOn));
      if (existing) {
        return replace(items, existing.id, (item) => ({
          ...item,
          units: item.units + command.units,
          dateKind: command.dateKind,
          confirmedOn: context.today,
        }));
      }
      return [
        ...items,
        {
          id: `lot-${command.id}`,
          foodId: food.id,
          names: food.names,
          category: food.category,
          tile: food.tile,
          location,
          level: "full",
          units: command.units,
          expiresOn,
          dateKind: command.dateKind,
          openedOn: null,
          addedOn: context.today,
          addedBy: context.by,
          confirmedOn: context.today,
        },
      ];
    }
    case "use_up":
      return replace(items, command.item.id, (item) =>
        item.units > command.units ? { ...item, units: item.units - command.units } : null,
      );
    case "freeze": {
      const lot = items.find((item) => item.id === command.item.id);
      if (!lot) return [...items];
      return rekey(items, { ...lot, location: command.to, expiresOn: command.expiresOn });
    }
    case "open":
      return replace(items, command.item.id, (item) => ({
        ...item,
        openedOn: item.openedOn ?? context.today,
      }));
    case "set_level":
      return replace(items, command.item.id, (item) => ({ ...item, level: command.level }));
    case "set_expiry": {
      const lot = items.find((item) => item.id === command.item.id);
      if (!lot) return [...items];
      return rekey(items, { ...lot, expiresOn: command.expiresOn, dateKind: command.dateKind });
    }
    case "confirm":
      return replace(items, command.item.id, (item) => ({ ...item, confirmedOn: context.today }));
    case "undo":
      return [...items];
  }
}
