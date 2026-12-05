import type { StockCommand } from "../data/stock";
import {
  addDays,
  type DateKind,
  defaultLocation,
  type FoodChoice,
  type IsoDate,
  type Location,
  predictedShelfLife,
  type ScanResult,
} from "../ui/model";

export type AddCommand = Extract<StockCommand, { type: "add" }>;

export type Draft = {
  food: FoodChoice;
  barcode: string | null;
  productName: string | null;
  location: Location;
  expiresOn: IsoDate | null;
  dateKind: DateKind;
  expiryTouched: boolean;
  units: number;
  shoppingItemId: string | null;
};

export type Sheet =
  | { kind: "empty" }
  | { kind: "resolving"; barcode: string }
  | { kind: "unknown"; barcode: string; productName: string | null }
  | { kind: "draft"; draft: Draft };

export type SessionEntry = { command: AddCommand; undone: boolean };

export type UnpackState = { sheet: Sheet; session: SessionEntry[] };

export type UnpackEvent =
  | { type: "read"; barcode: string }
  | { type: "resolved"; result: ScanResult }
  | { type: "pick"; food: FoodChoice; shoppingItemId?: string }
  | { type: "set_location"; location: Location }
  | { type: "set_expiry"; expiresOn: IsoDate | null; dateKind: DateKind }
  | { type: "set_units"; units: number }
  | { type: "commit" }
  | { type: "discard" }
  | { type: "quick_add"; food: FoodChoice; units: number; shoppingItemId: string }
  | { type: "undo"; commandId: string };

export type UnpackContext = { locations: readonly Location[]; today: IsoDate; newId: () => string };

/** What the screen does after a step: send these add commands, and give feedback for a bump. */
export type UnpackStep = { state: UnpackState; send: AddCommand[]; bumped: boolean };

export const initialUnpack: UnpackState = { sheet: { kind: "empty" }, session: [] };

function predicted(food: FoodChoice, location: Location, today: IsoDate): IsoDate | null {
  const days = predictedShelfLife(food, location);
  return days === null ? null : addDays(today, days);
}

export function draftFor(
  food: FoodChoice,
  context: UnpackContext,
  extra: Partial<Pick<Draft, "barcode" | "productName" | "units" | "shoppingItemId">> = {},
): Draft {
  const location = defaultLocation(food, context.locations);
  return {
    food,
    barcode: null,
    productName: null,
    units: 1,
    shoppingItemId: null,
    ...extra,
    location,
    expiresOn: predicted(food, location, context.today),
    dateKind: food.dateKind,
    expiryTouched: false,
  };
}

function command(draft: Draft, id: string): AddCommand {
  return {
    type: "add",
    id,
    food: draft.food,
    location: draft.location,
    expiresOn: draft.expiresOn,
    dateKind: draft.dateKind,
    units: draft.units,
    barcode: draft.barcode,
    shoppingItemId: draft.shoppingItemId,
  };
}

function withDraft(state: UnpackState, change: (draft: Draft) => Draft): UnpackState {
  if (state.sheet.kind !== "draft") return state;
  return { ...state, sheet: { kind: "draft", draft: change(state.sheet.draft) } };
}

export function unpack(state: UnpackState, event: UnpackEvent, context: UnpackContext): UnpackStep {
  const done = (next: UnpackState, send: AddCommand[] = [], bumped = false): UnpackStep => ({
    state: next,
    send,
    bumped,
  });
  const commitOpen = (): { session: SessionEntry[]; send: AddCommand[] } => {
    if (state.sheet.kind !== "draft") return { session: state.session, send: [] };
    const add = command(state.sheet.draft, context.newId());
    return { session: [...state.session, { command: add, undone: false }], send: [add] };
  };
  const { sheet } = state;

  switch (event.type) {
    case "read": {
      if (sheet.kind === "draft" && sheet.draft.barcode === event.barcode) {
        return done(
          withDraft(state, (d) => ({ ...d, units: d.units + 1 })),
          [],
          true,
        );
      }
      if (sheet.kind !== "empty" && sheet.kind !== "draft" && sheet.barcode === event.barcode) {
        return done(state);
      }
      const { session, send } = commitOpen();
      return done({ session, sheet: { kind: "resolving", barcode: event.barcode } }, send);
    }
    case "resolved": {
      if (sheet.kind !== "resolving" || sheet.barcode !== event.result.barcode) return done(state);
      const { result } = event;
      if (result.kind === "unknown") {
        return done({
          ...state,
          sheet: { kind: "unknown", barcode: result.barcode, productName: result.productName },
        });
      }
      return done({
        ...state,
        sheet: {
          kind: "draft",
          draft: draftFor(result.food, context, {
            barcode: result.barcode,
            productName: result.productName,
          }),
        },
      });
    }
    case "pick": {
      const carried =
        sheet.kind === "draft"
          ? {
              barcode: sheet.draft.barcode,
              productName: sheet.draft.productName,
              units: sheet.draft.units,
              shoppingItemId: sheet.draft.shoppingItemId,
            }
          : sheet.kind === "unknown" || sheet.kind === "resolving"
            ? {
                barcode: sheet.barcode,
                productName: sheet.kind === "unknown" ? sheet.productName : null,
              }
            : {};
      const shoppingItemId =
        event.shoppingItemId ?? ("shoppingItemId" in carried ? carried.shoppingItemId : null);
      return done({
        ...state,
        sheet: {
          kind: "draft",
          draft: draftFor(event.food, context, { ...carried, shoppingItemId }),
        },
      });
    }
    case "set_location":
      return done(
        withDraft(state, (d) => ({
          ...d,
          location: event.location,
          expiresOn: d.expiryTouched
            ? d.expiresOn
            : predicted(d.food, event.location, context.today),
        })),
      );
    case "set_expiry":
      return done(
        withDraft(state, (d) => ({
          ...d,
          expiresOn: event.expiresOn,
          dateKind: event.dateKind,
          expiryTouched: true,
        })),
      );
    case "set_units":
      return done(withDraft(state, (d) => ({ ...d, units: Math.max(1, event.units) })));
    case "commit": {
      const { session, send } = commitOpen();
      return done({ session, sheet: { kind: "empty" } }, send);
    }
    case "discard":
      return done({ ...state, sheet: { kind: "empty" } });
    case "quick_add": {
      const add = command(
        draftFor(event.food, context, { units: event.units, shoppingItemId: event.shoppingItemId }),
        context.newId(),
      );
      return done({ ...state, session: [...state.session, { command: add, undone: false }] }, [
        add,
      ]);
    }
    case "undo":
      return done({
        ...state,
        session: state.session.map((entry) =>
          entry.command.id === event.commandId ? { ...entry, undone: true } : entry,
        ),
      });
  }
}

export function addedCount(session: readonly SessionEntry[]): number {
  return session.reduce((sum, entry) => sum + (entry.undone ? 0 : entry.command.units), 0);
}
