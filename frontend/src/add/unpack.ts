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
  /** Someone set a real date; until then the date is the estimate. */
  expiryTouched: boolean;
  units: number;
  shoppingItem: ShoppingItem | null;
};

export type Sheet =
  | { kind: "empty" }
  | { kind: "resolving"; barcode: string }
  | { kind: "unknown"; source: Source; productName: string | null; units: number }
  | { kind: "draft"; draft: Draft };

/** One row of "Scanned this unpack": one food added to one place, perhaps a few times. */
export type SessionEntry = {
  id: string;
  /** Every command undo takes back, in the order they were sent. */
  commands: string[];
  food: FoodChoice;
  location: Location;
  barcode: string | null;
  expiresOn: IsoDate | null;
  dateKind: DateKind;
  estimated: boolean;
  units: number;
  /** The food was on the shopping list when it was added. */
  fromList: boolean;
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

export type Expiry = { expiresOn: IsoDate | null; dateKind: DateKind; estimated: boolean };

export type UnpackEvent =
  | { type: "read"; barcode: string }
  | { type: "resolved"; result: ScanResult }
  | { type: "receipt"; items: ReceiptItem[] }
  | { type: "pick"; food: FoodChoice; shoppingItem?: ShoppingItem }
  | { type: "set_location"; location: Location }
  | { type: "set_expiry"; expiresOn: IsoDate | null; dateKind: DateKind }
  | { type: "set_units"; units: number }
  | { type: "commit" }
  | { type: "discard" }
  | { type: "quick_add"; food: FoodChoice; shoppingItem: ShoppingItem }
  | {
      type: "add_now";
      food: FoodChoice;
      units: number;
      location?: Location;
      source?: Source;
      expiry?: Expiry;
      /** Commands the add depends on, such as creating the food. They go first. */
      before?: Command[];
    }
  | { type: "set_date"; entryId: string; expiresOn: IsoDate; dateKind: DateKind }
  | { type: "undo"; entryId: string };

export type UnpackContext = {
  locations: readonly Location[];
  today: IsoDate;
  newId: () => string;
  now: () => string;
  /** Foods on the shopping list, so the session can say how many came off it. */
  listedFoodIds?: ReadonlySet<string>;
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
    Pick<Draft, "source" | "linkedFoodId" | "productName" | "units" | "shoppingItem" | "location">
  > = {},
): Draft {
  const location = extra.location ?? defaultLocation(food, context.locations);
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

/** The last row, if the next scan of its code should count as one more of it. */
export function lastEntry(state: UnpackState): SessionEntry | undefined {
  const last = state.session.at(-1);
  return last && !last.undone ? last : undefined;
}

/** A read of the code that is open or was just added: no lookup needed. */
export function isRepeat(state: UnpackState, barcode: string): boolean {
  const { sheet } = state;
  if (sheetBarcode(sheet) === barcode) return true;
  return sheet.kind === "empty" && lastEntry(state)?.barcode === barcode;
}

function stamp(context: UnpackContext) {
  return { id: context.newId(), occurred_at: context.now() };
}

function addCommand(
  context: UnpackContext,
  lot: Pick<SessionEntry, "food" | "location" | "expiresOn" | "dateKind" | "units" | "estimated">,
): AddCommand {
  return {
    type: "add",
    ...stamp(context),
    food_id: lot.food.id,
    location_id: lot.location.id,
    expires_on: lot.expiresOn,
    date_kind: lot.dateKind,
    units: lot.units,
    estimated: lot.estimated,
  };
}

/**
 * The add, plus what the server cannot infer: linking a scanned code or a receipt line to the
 * chosen food, and taking a typed shopping list entry off the list. Food entries leave the list
 * with the add.
 */
function commit(
  draft: Draft,
  context: UnpackContext,
  before: Command[] = [],
): { entry: SessionEntry; send: Command[] } {
  const estimated = !draft.expiryTouched && draft.expiresOn !== null;
  const command = addCommand(context, { ...draft, estimated });
  const send: Command[] = [...before, command];
  const { source } = draft;
  if (source && draft.linkedFoodId !== draft.food.id) {
    const link = stamp(context);
    send.push(
      source.kind === "barcode"
        ? { type: "link_barcode", ...link, barcode: source.code, food_id: draft.food.id }
        : { type: "link_receipt_text", ...link, text: source.text, food_id: draft.food.id },
    );
  }
  const commands = [command.id];
  const listed = draft.shoppingItem;
  if (listed && listed.foodId !== draft.food.id) {
    const target = listed.foodId
      ? { food_id: listed.foodId }
      : { text: listed.text ?? listed.name };
    const remove: Command = { type: "shopping_remove", ...stamp(context), ...target };
    send.push(remove);
    commands.push(remove.id);
  }
  return {
    entry: {
      id: command.id,
      commands,
      food: draft.food,
      location: draft.location,
      barcode: source?.kind === "barcode" ? source.code : null,
      expiresOn: draft.expiresOn,
      dateKind: draft.dateKind,
      estimated,
      units: draft.units,
      fromList: context.listedFoodIds?.has(draft.food.id) ?? false,
      undone: false,
    },
    send,
  };
}

function sheetSource(sheet: Sheet): Source | null {
  if (sheet.kind === "resolving") return { kind: "barcode", code: sheet.barcode };
  return sheet.kind === "draft"
    ? sheet.draft.source
    : sheet.kind === "unknown"
      ? sheet.source
      : null;
}

function sameSource(a: Source | null, b: Source): boolean {
  if (a?.kind === "barcode" && b.kind === "barcode") return a.code === b.code;
  return a?.kind === "receipt" && b.kind === "receipt" && a.text === b.text;
}

/** The scanned code the sheet shows or waits for, if any. */
export function sheetBarcode(sheet: Sheet): string | null {
  const source = sheetSource(sheet);
  return source?.kind === "barcode" ? source.code : null;
}

function fromReceipt(sheet: Sheet): sheet is ReceiptSheet {
  return sheet.kind !== "resolving" && sheetSource(sheet)?.kind === "receipt";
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
  if (item.match.kind === "unknown") {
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

function withEntry(
  state: UnpackState,
  id: string,
  change: (entry: SessionEntry) => SessionEntry,
): UnpackState {
  return { ...state, session: state.session.map((e) => (e.id === id ? change(e) : e)) };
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
  /** After a sheet item is done: the parked receipt line, or the next one. */
  const advance = (rest: ReceiptItem[]) => ({
    queue: rest,
    parked: null,
    sheet: sheetFor(rest, state.parked, context),
  });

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
      const last = lastEntry(state);
      if (sheet.kind === "empty" && last && last.barcode === event.barcode) {
        const more = addCommand(context, { ...last, units: 1 });
        return done(
          withEntry(state, last.id, (e) => ({
            ...e,
            units: e.units + 1,
            commands: [...e.commands, more.id],
          })),
          [more],
          true,
        );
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
      const draft = draftFor(result.food, context, {
        source: { kind: "barcode", code: result.barcode },
        linkedFoodId: result.kind === "known" ? result.food.id : null,
        productName: result.productName,
      });
      if (result.kind === "known") {
        const { entry, send } = commit(draft, context);
        return done(
          { ...state, ...advance(state.queue), session: [...state.session, entry] },
          send,
          true,
        );
      }
      return done({ ...state, sheet: { kind: "draft", draft } });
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
      return done({ ...state, ...advance(rest), session }, send);
    }
    case "discard":
      return done({ ...state, ...advance(queue) });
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
    case "add_now": {
      const draft = draftFor(event.food, context, {
        units: event.units,
        source: event.source ?? null,
        ...(event.location ? { location: event.location } : {}),
      });
      const dated = event.expiry
        ? {
            ...draft,
            expiresOn: event.expiry.expiresOn,
            dateKind: event.expiry.dateKind,
            expiryTouched: !event.expiry.estimated,
          }
        : draft;
      const { entry, send } = commit(dated, context, event.before);
      const session = [...state.session, entry];
      const { source } = event;
      if (!source || !sameSource(sheetSource(sheet), source))
        return done({ ...state, session }, send);
      const rest = source.kind === "receipt" ? known(queue, source.text, event.food) : queue;
      return done({ ...state, ...advance(rest), session }, send);
    }
    case "set_date": {
      const entry = state.session.find((e) => e.id === event.entryId);
      if (!entry || entry.undone) return done(state);
      const command: Command = {
        type: "set_expiry",
        ...stamp(context),
        lot: {
          food_id: entry.food.id,
          location_id: entry.location.id,
          expires_on: entry.expiresOn,
        },
        expires_on: event.expiresOn,
        date_kind: event.dateKind,
      };
      return done(
        withEntry(state, entry.id, (e) => ({
          ...e,
          expiresOn: event.expiresOn,
          dateKind: event.dateKind,
          estimated: false,
          commands: [...e.commands, command.id],
        })),
        [command],
      );
    }
    case "undo":
      return done(withEntry(state, event.entryId, (e) => ({ ...e, undone: true })));
  }
}

export function addedCount(session: readonly SessionEntry[]): number {
  return session.reduce((sum, entry) => sum + (entry.undone ? 0 : entry.units), 0);
}
