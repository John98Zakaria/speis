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
  barcode: string | null;
  /** The food the barcode is already linked to on the server, if any. */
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
  | { kind: "unknown"; barcode: string; productName: string | null }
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

export type UnpackState = { sheet: Sheet; session: SessionEntry[] };

export type Expiry = { expiresOn: IsoDate | null; dateKind: DateKind; estimated: boolean };

export type UnpackEvent =
  | { type: "read"; barcode: string }
  | { type: "resolved"; result: ScanResult }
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
      barcode?: string;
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

export const initialUnpack: UnpackState = { sheet: { kind: "empty" }, session: [] };

function predicted(food: FoodChoice, location: Location, today: IsoDate): IsoDate | null {
  const days = predictedShelfLife(food, location);
  return days === null ? null : addDays(today, days);
}

export function draftFor(
  food: FoodChoice,
  context: UnpackContext,
  extra: Partial<
    Pick<Draft, "barcode" | "linkedFoodId" | "productName" | "units" | "shoppingItem" | "location">
  > = {},
): Draft {
  const location = extra.location ?? defaultLocation(food, context.locations);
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

/** The last row, if the next scan of its code should count as one more of it. */
export function lastEntry(state: UnpackState): SessionEntry | undefined {
  const last = state.session.at(-1);
  return last && !last.undone ? last : undefined;
}

/** A read of the code that is open or was just added: one more unit, no lookup needed. */
export function isRepeat(state: UnpackState, barcode: string): boolean {
  const { sheet } = state;
  if (sheet.kind === "draft") return sheet.draft.barcode === barcode;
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
 * The add, plus what the server cannot infer: linking a scanned code to the chosen food, and
 * taking a typed shopping list entry off the list. Food entries leave the list with the add.
 */
function commit(
  draft: Draft,
  context: UnpackContext,
  before: Command[] = [],
): { entry: SessionEntry; send: Command[] } {
  const estimated = !draft.expiryTouched && draft.expiresOn !== null;
  const command = addCommand(context, { ...draft, estimated });
  const send: Command[] = [...before, command];
  if (draft.barcode && draft.linkedFoodId !== draft.food.id) {
    send.push({
      type: "link_barcode",
      ...stamp(context),
      barcode: draft.barcode,
      food_id: draft.food.id,
    });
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
      barcode: draft.barcode,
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

  switch (event.type) {
    case "read": {
      if (sheet.kind === "draft" && sheet.draft.barcode === event.barcode) {
        return done(
          withDraft(state, (d) => ({ ...d, units: d.units + 1 })),
          [],
          true,
        );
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
      const draft = draftFor(result.food, context, {
        barcode: result.barcode,
        linkedFoodId: result.kind === "known" ? result.food.id : null,
        productName: result.productName,
      });
      if (result.kind === "known") {
        const { entry, send } = commit(draft, context);
        return done({ sheet: { kind: "empty" }, session: [...state.session, entry] }, send, true);
      }
      return done({ ...state, sheet: { kind: "draft", draft } });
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
          : sheet.kind === "unknown" || sheet.kind === "resolving"
            ? {
                barcode: sheet.barcode,
                productName: sheet.kind === "unknown" ? sheet.productName : null,
              }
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
    case "add_now": {
      const draft = draftFor(event.food, context, {
        units: event.units,
        barcode: event.barcode ?? null,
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
      const next = sheet.kind === "unknown" ? { kind: "empty" as const } : sheet;
      return done({ sheet: next, session: [...state.session, entry] }, send);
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
