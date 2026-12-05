import type { AddCommand } from "../data/commands";
import type { Command } from "../data/speis";
import {
  addDays,
  type DateKind,
  defaultLocation,
  type FoodChoice,
  type IsoDate,
  type Location,
  predictedShelfLife,
  type ScanResult,
  type ShoppingItem,
} from "../ui/model";

export type Draft = {
  food: FoodChoice;
  /** The scanned code, so a confirmed food can be linked to it. */
  barcode: string | null;
  /** The food the code is already linked to on the server, if any. */
  linkedFoodId: string | null;
  productName: string | null;
  location: Location;
  expiresOn: IsoDate | null;
  dateKind: DateKind;
  expiryTouched: boolean;
  units: number;
  shoppingItem: ShoppingItem | null;
};

export type Sheet =
  | { kind: "empty" }
  | { kind: "resolving"; barcode: string }
  | { kind: "unknown"; barcode: string; productName: string | null }
  | { kind: "draft"; draft: Draft };

export type SessionEntry = {
  command: AddCommand;
  /** Commands that undo must take back with the add: the list entry it ticked off. */
  alsoUndo: string[];
  food: FoodChoice;
  location: Location;
  undone: boolean;
};

export type UnpackState = { sheet: Sheet; session: SessionEntry[] };

/** A change to the item in a form, the same for a scan and a receipt line. */
export type DraftEdit =
  | { type: "set_location"; location: Location }
  | { type: "set_expiry"; expiresOn: IsoDate | null; dateKind: DateKind }
  | { type: "set_units"; units: number };

export type UnpackEvent =
  | DraftEdit
  | { type: "read"; barcode: string }
  | { type: "resolved"; result: ScanResult }
  | { type: "pick"; food: FoodChoice; shoppingItem?: ShoppingItem }
  | { type: "commit" }
  | { type: "discard" }
  | { type: "quick_add"; food: FoodChoice; shoppingItem: ShoppingItem }
  | { type: "undo"; commandId: string }
  | { type: "added"; entries: SessionEntry[] };

export type UnpackContext = {
  locations: readonly Location[];
  today: IsoDate;
  newId: () => string;
  now: () => string;
};

/** What the screen does after a step: send these commands, and give feedback for a bump. */
export type UnpackStep = { state: UnpackState; send: Command[]; bumped: boolean };

export const initialUnpack: UnpackState = { sheet: { kind: "empty" }, session: [] };

function predicted(food: FoodChoice, location: Location, today: IsoDate): IsoDate | null {
  const days = predictedShelfLife(food, location);
  return days === null ? null : addDays(today, days);
}

export function draftFor(
  food: FoodChoice,
  context: UnpackContext,
  extra: Partial<
    Pick<Draft, "barcode" | "linkedFoodId" | "productName" | "units" | "shoppingItem">
  > = {},
): Draft {
  const location = defaultLocation(food, context.locations);
  return {
    food,
    barcode: null,
    linkedFoodId: null,
    productName: null,
    units: 1,
    shoppingItem: null,
    ...extra,
    location,
    expiresOn: predicted(food, location, context.today),
    dateKind: food.dateKind,
    expiryTouched: false,
  };
}

/**
 * The add, plus what the server cannot infer: linking a scanned code to the chosen food, and
 * taking a typed shopping list entry off the list. Food entries leave the list with the add.
 */
export function editDraft(draft: Draft, edit: DraftEdit, context: UnpackContext): Draft {
  switch (edit.type) {
    case "set_location":
      return {
        ...draft,
        location: edit.location,
        expiresOn: draft.expiryTouched
          ? draft.expiresOn
          : predicted(draft.food, edit.location, context.today),
      };
    case "set_expiry":
      return { ...draft, expiresOn: edit.expiresOn, dateKind: edit.dateKind, expiryTouched: true };
    case "set_units":
      return { ...draft, units: Math.max(1, edit.units) };
  }
}

export function commit(
  draft: Draft,
  context: UnpackContext,
): { entry: SessionEntry; send: Command[] } {
  const stamp = () => ({ id: context.newId(), occurred_at: context.now() });
  const command: AddCommand = {
    type: "add",
    ...stamp(),
    food_id: draft.food.id,
    location_id: draft.location.id,
    expires_on: draft.expiresOn,
    date_kind: draft.dateKind,
    units: draft.units,
  };
  const send: Command[] = [command];
  if (draft.barcode && draft.linkedFoodId !== draft.food.id) {
    send.push({ type: "link_barcode", ...stamp(), barcode: draft.barcode, food_id: draft.food.id });
  }
  const alsoUndo: string[] = [];
  const listed = draft.shoppingItem;
  if (listed && listed.foodId !== draft.food.id) {
    const target = listed.foodId
      ? { food_id: listed.foodId }
      : { text: listed.text ?? listed.name };
    const remove: Command = { type: "shopping_remove", ...stamp(), ...target };
    send.push(remove);
    alsoUndo.push(remove.id);
  }
  return {
    entry: { command, alsoUndo, food: draft.food, location: draft.location, undone: false },
    send,
  };
}

/** The scanned code the sheet shows or waits for, if any. */
export function sheetBarcode(sheet: Sheet): string | null {
  if (sheet.kind === "draft") return sheet.draft.barcode;
  return sheet.kind === "empty" ? null : sheet.barcode;
}

function withDraft(state: UnpackState, change: (draft: Draft) => Draft): UnpackState {
  if (state.sheet.kind !== "draft") return state;
  return { ...state, sheet: { kind: "draft", draft: change(state.sheet.draft) } };
}

export function unpack(state: UnpackState, event: UnpackEvent, context: UnpackContext): UnpackStep {
  const done = (next: UnpackState, send: Command[] = [], bumped = false): UnpackStep => ({
    state: next,
    send,
    bumped,
  });
  const commitOpen = (): { session: SessionEntry[]; send: Command[] } => {
    if (state.sheet.kind !== "draft") return { session: state.session, send: [] };
    const { entry, send } = commit(state.sheet.draft, context);
    return { session: [...state.session, entry], send };
  };
  const { sheet } = state;

  switch (event.type) {
    case "read": {
      if (sheetBarcode(sheet) === event.barcode) {
        return sheet.kind === "draft"
          ? done(
              withDraft(state, (d) => ({ ...d, units: d.units + 1 })),
              [],
              true,
            )
          : done(state);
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
            linkedFoodId: result.kind === "known" ? result.food.id : null,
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
              linkedFoodId: sheet.draft.linkedFoodId,
              productName: sheet.draft.productName,
              units: sheet.draft.units,
              shoppingItem: sheet.draft.shoppingItem,
            }
          : sheet.kind === "unknown"
            ? { barcode: sheet.barcode, productName: sheet.productName }
            : sheet.kind === "resolving"
              ? { barcode: sheet.barcode }
              : {};
      const shoppingItem =
        event.shoppingItem ?? ("shoppingItem" in carried ? carried.shoppingItem : null);
      return done({
        ...state,
        sheet: {
          kind: "draft",
          draft: draftFor(event.food, context, { ...carried, shoppingItem }),
        },
      });
    }
    case "set_location":
    case "set_expiry":
    case "set_units":
      return done(withDraft(state, (d) => editDraft(d, event, context)));
    case "commit": {
      const { session, send } = commitOpen();
      return done({ session, sheet: { kind: "empty" } }, send);
    }
    case "discard":
      return done({ ...state, sheet: { kind: "empty" } });
    case "quick_add": {
      const { entry, send } = commit(
        draftFor(event.food, context, {
          units: event.shoppingItem.units,
          shoppingItem: event.shoppingItem,
        }),
        context,
      );
      return done({ ...state, session: [...state.session, entry] }, send);
    }
    case "undo":
      return done({
        ...state,
        session: state.session.map((entry) =>
          entry.command.id === event.commandId ? { ...entry, undone: true } : entry,
        ),
      });
    case "added":
      return done({ ...state, session: [...state.session, ...event.entries] });
  }
}

export function addedCount(session: readonly SessionEntry[]): number {
  return session.reduce((sum, entry) => sum + (entry.undone ? 0 : (entry.command.units ?? 1)), 0);
}
