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
  type ReceiptItem,
  type ScanResult,
  type ShoppingItem,
} from "../ui/model";

/** What the item on the sheet came from, so a confirmed food can be linked to it. */
export type Source = { kind: "barcode"; code: string } | { kind: "receipt"; text: string };

export type Draft = {
  food: FoodChoice;
  source: Source | null;
  /** The food the source is already linked to on the server, if any. */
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
  | { kind: "unknown"; source: Source; productName: string | null; units: number }
  | { kind: "draft"; draft: Draft };

export type SessionEntry = {
  command: AddCommand;
  /** Commands that undo must take back with the add: the list entry it ticked off. */
  alsoUndo: string[];
  food: FoodChoice;
  location: Location;
  undone: boolean;
};

/** The sheet of a receipt line, which a scan parks until the scanned item is done. */
type ReceiptSheet = Extract<Sheet, { kind: "draft" | "unknown" }>;

/**
 * `queue` holds the receipt lines not yet added or dropped. While a line is on the sheet or
 * parked, it is still the head of the queue.
 */
export type UnpackState = {
  sheet: Sheet;
  session: SessionEntry[];
  queue: ReceiptItem[];
  parked: ReceiptSheet | null;
};

/** A change to the item in a form, the same for a scan and a receipt line. */
export type DraftEdit =
  | { type: "set_location"; location: Location }
  | { type: "set_expiry"; expiresOn: IsoDate | null; dateKind: DateKind }
  | { type: "set_units"; units: number };

export type UnpackEvent =
  | DraftEdit
  | { type: "read"; barcode: string }
  | { type: "resolved"; result: ScanResult }
  | { type: "receipt"; items: ReceiptItem[] }
  | { type: "pick"; food: FoodChoice; shoppingItem?: ShoppingItem }
  | { type: "commit" }
  | { type: "discard" }
  | { type: "quick_add"; food: FoodChoice; shoppingItem: ShoppingItem }
  | { type: "undo"; commandId: string };

export type UnpackContext = {
  locations: readonly Location[];
  today: IsoDate;
  newId: () => string;
  now: () => string;
};

/** What the screen does after a step: send these commands, and give feedback for a bump. */
export type UnpackStep = { state: UnpackState; send: Command[]; bumped: boolean };

export const initialUnpack: UnpackState = {
  sheet: { kind: "empty" },
  session: [],
  queue: [],
  parked: null,
};

function predicted(food: FoodChoice, location: Location, today: IsoDate): IsoDate | null {
  const days = predictedShelfLife(food, location);
  return days === null ? null : addDays(today, days);
}

export function draftFor(
  food: FoodChoice,
  context: UnpackContext,
  extra: Partial<
    Pick<Draft, "source" | "linkedFoodId" | "productName" | "units" | "shoppingItem">
  > = {},
): Draft {
  const location = defaultLocation(food, context.locations);
  return {
    food,
    source: null,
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
 * The add, plus what the server cannot infer: linking a scanned code or a receipt line to the
 * chosen food, and taking a typed shopping list entry off the list. Food entries leave the list
 * with the add.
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
  const { source } = draft;
  if (source && draft.linkedFoodId !== draft.food.id) {
    send.push(
      source.kind === "barcode"
        ? { type: "link_barcode", ...stamp(), barcode: source.code, food_id: draft.food.id }
        : { type: "link_receipt_text", ...stamp(), text: source.text, food_id: draft.food.id },
    );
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
  if (sheet.kind === "resolving") return sheet.barcode;
  const source =
    sheet.kind === "draft" ? sheet.draft.source : sheet.kind === "unknown" ? sheet.source : null;
  return source?.kind === "barcode" ? source.code : null;
}

function fromReceipt(sheet: Sheet): sheet is ReceiptSheet {
  const source =
    sheet.kind === "draft" ? sheet.draft.source : sheet.kind === "unknown" ? sheet.source : null;
  return source?.kind === "receipt";
}

/** What the sheet is about: a scanned code, a receipt line, or nothing yet. */
export function sheetItem(state: UnpackState): string | ReceiptItem | null {
  const code = sheetBarcode(state.sheet);
  if (code !== null) return code;
  return fromReceipt(state.sheet) ? (state.queue[0] ?? null) : null;
}

/** The receipt lines after the one on the sheet. */
export function receiptLeft(state: UnpackState): number {
  return state.queue.length - (fromReceipt(state.sheet) ? 1 : 0);
}

/** An empty sheet takes the parked receipt line, or else the next one. */
function sheetFor(
  queue: ReceiptItem[],
  parked: ReceiptSheet | null,
  context: UnpackContext,
): Sheet {
  if (parked) return parked;
  const [item] = queue;
  if (!item) return { kind: "empty" };
  const source: Source = { kind: "receipt", text: item.text };
  if (item.match.kind === "unknown" || item.match.kind === "not_food") {
    return { kind: "unknown", source, productName: null, units: item.units };
  }
  return {
    kind: "draft",
    draft: draftFor(item.match.food, context, {
      source,
      linkedFoodId: item.match.kind === "known" ? item.match.food.id : null,
      units: item.units,
    }),
  };
}

/** The added food is what every later line with the same text is. */
function known(queue: ReceiptItem[], text: string, food: FoodChoice): ReceiptItem[] {
  return queue.map((item) =>
    item.text === text ? { ...item, match: { kind: "known", food } } : item,
  );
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
  const queue = fromReceipt(sheet) ? state.queue.slice(1) : state.queue;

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
      const resolving: Sheet = { kind: "resolving", barcode: event.barcode };
      if (fromReceipt(sheet)) return done({ ...state, sheet: resolving, parked: sheet });
      const { session, send } = commitOpen();
      return done({ ...state, session, sheet: resolving }, send);
    }
    case "resolved": {
      if (sheet.kind !== "resolving" || sheet.barcode !== event.result.barcode) return done(state);
      const { result } = event;
      if (result.kind === "unknown") {
        return done({
          ...state,
          sheet: {
            kind: "unknown",
            source: { kind: "barcode", code: result.barcode },
            productName: result.productName,
            units: 1,
          },
        });
      }
      return done({
        ...state,
        sheet: {
          kind: "draft",
          draft: draftFor(result.food, context, {
            source: { kind: "barcode", code: result.barcode },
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
              source: sheet.draft.source,
              linkedFoodId: sheet.draft.linkedFoodId,
              productName: sheet.draft.productName,
              units: sheet.draft.units,
              shoppingItem: sheet.draft.shoppingItem,
            }
          : sheet.kind === "unknown"
            ? { source: sheet.source, productName: sheet.productName, units: sheet.units }
            : sheet.kind === "resolving"
              ? { source: { kind: "barcode", code: sheet.barcode } as const }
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
    case "receipt":
      return done({
        ...state,
        queue: event.items,
        parked: null,
        sheet:
          sheet.kind === "empty" || fromReceipt(sheet)
            ? sheetFor(event.items, null, context)
            : sheet,
      });
    case "commit": {
      const { session, send } = commitOpen();
      const rest =
        sheet.kind === "draft" && sheet.draft.source?.kind === "receipt"
          ? known(queue, sheet.draft.source.text, sheet.draft.food)
          : queue;
      return done(
        { session, queue: rest, parked: null, sheet: sheetFor(rest, state.parked, context) },
        send,
      );
    }
    case "discard":
      return done({ ...state, queue, parked: null, sheet: sheetFor(queue, state.parked, context) });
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
  }
}

export function addedCount(session: readonly SessionEntry[]): number {
  return session.reduce((sum, entry) => sum + (entry.undone ? 0 : (entry.command.units ?? 1)), 0);
}
