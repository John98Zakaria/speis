import type { TFunction } from "i18next";
import type { components } from "../api/schema";

export type Language = "de" | "en";

/** A calendar date as `YYYY-MM-DD`. Never converted to a `Date` in local time. */
export type IsoDate = string;

export type Names = Record<Language, string>;
export type Level = "full" | "half" | "low";
export type DateKind = "use_by" | "best_before";
export type LocationKind = "fridge" | "freezer" | "pantry" | "other";
export type TileHue =
  | "cream"
  | "green"
  | "peach"
  | "lilac"
  | "blue"
  | "red"
  | "butter"
  | "amber"
  | "grey";
export type MemberHue = "blue" | "peach" | "green" | "lilac";
export type Category = components["schemas"]["FoodOut"]["category"];
export type LotKey = components["schemas"]["LotKey"];

export type MemberRef = { name: string; initial: string; hue: MemberHue };

export type Member = MemberRef & {
  id: string;
  role: "owner" | "member";
  isYou: boolean;
};

export type Location = { id: string; name: string; kind: LocationKind };

export type HouseholdRef = { id: string; name: string; isMain: boolean; members: number };

export type Me = {
  id: string;
  name: string;
  language: Language;
  mainHouseholdId: string;
  households: HouseholdRef[];
};

export type MonthStats = { eaten: number; frozen: number; discarded: number };

export type Household = {
  id: string;
  name: string;
  role: "owner" | "member";
  members: Member[];
  locations: Location[];
  thisMonth: MonthStats;
  lastMonthDiscarded: number;
  rescuedThisWeek: number;
};

/** A generic food the user can add: from the frequent grid, search, a scan, or the shopping list. */
export type FoodChoice = {
  id: string;
  names: Names;
  category: Category;
  tile: TileHue;
  locationKind: LocationKind;
  defaultLocationId: string | null;
  /** Expected shelf life in days, by location id. */
  predictedDays: Record<string, number>;
  openedDays: number | null;
  dateKind: DateKind;
  addCount: number;
  staple: boolean;
  /** The household made this food, so it may rename it. */
  custom: boolean;
};

/** One lot: all units of one food in one location with one expiry date. */
export type StockItem = {
  id: string;
  key: LotKey;
  foodId: string;
  names: Names;
  category: Category;
  tile: TileHue;
  location: Location;
  level: Level;
  units: number;
  expiresOn: IsoDate | null;
  dateKind: DateKind;
  openedOn: IsoDate | null;
  needsReview: boolean;
  /** From the food: expected shelf life by location id, and after opening. */
  predictedDays: Record<string, number>;
  openedDays: number | null;
  addedOn: IsoDate;
  addedBy: MemberRef | null;
  confirmedOn: IsoDate;
};

export type ShoppingItem = {
  id: string;
  name: string;
  foodId: string | null;
  text: string | null;
  units: number;
  source: "auto" | "manual";
  addedBy: MemberRef | null;
  checked: boolean;
};

export type ScanResult =
  | { kind: "known"; barcode: string; food: FoodChoice; productName: string | null }
  | { kind: "suggested"; barcode: string; food: FoodChoice; productName: string | null }
  | { kind: "unknown"; barcode: string; productName: string | null };

export type ReceiptItem = {
  text: string;
  units: number;
  match: { kind: "known" | "suggested"; food: FoodChoice } | { kind: "unknown" };
};

export type HistoryKind =
  | "added"
  | "opened"
  | "level_set"
  | "used_up"
  | "discarded"
  | "frozen"
  | "expiry_set"
  | "confirmed"
  | "moved";

export type HistoryEntry = {
  id: string;
  kind: HistoryKind;
  on: IsoDate;
  by: MemberRef | null;
  location: string;
  level: Level | null;
};

export type Invite = { code: string; url: string; expiresOn: IsoDate };

const DAY_MS = 86_400_000;

/** A lot nobody has added or confirmed for longer than this is unsure. */
export const UNSURE_AFTER_DAYS = 21;

function dayNumber(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY_MS;
}

export function toIsoDate(date: Date): IsoDate {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso(): IsoDate {
  return toIsoDate(new Date());
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round(dayNumber(to) - dayNumber(from));
}

function utc(date: IsoDate): Date {
  return new Date(dayNumber(date) * DAY_MS);
}

export function formatDate(date: IsoDate, language: Language, style: "long" | "short"): string {
  const options: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }
      : { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" };
  return new Intl.DateTimeFormat(language, options).format(utc(date));
}

export function formatDayMonth(date: IsoDate, language: Language): string {
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(utc(date));
}

/** "today", "yesterday", "3 days ago", "in 2 days", or "28 Nov" beyond a week. */
export function relativeDay(
  date: IsoDate,
  today: IsoDate,
  t: TFunction,
  language: Language,
): string {
  const days = daysBetween(today, date);
  if (days === 0) return t("relative.today");
  if (days === -1) return t("relative.yesterday");
  if (days === 1) return t("relative.tomorrow");
  if (days < 0 && days > -7) return t("relative.daysAgo", { count: -days });
  if (days > 0 && days < 7) return t("relative.inDays", { count: days });
  return formatDayMonth(date, language);
}

export function shortLabel(name: string): string {
  const letters = [...name.replace(/[^\p{L}]/gu, "")];
  return (letters[0] ?? "?").toUpperCase() + (letters[1] ?? "").toLowerCase();
}

export type Tone = "red" | "amber" | "green" | "none";

export type ExpiryBadge = {
  tone: Tone;
  /** Filled for a use-by date, outlined for a best-before date. */
  filled: boolean;
  /** A passed best-before date reads "Check it" with an eye icon. */
  check: boolean;
  label: string;
  caption: string;
};

export function expiryTone(days: number | null): Tone {
  if (days === null) return "none";
  if (days <= 0) return "red";
  if (days <= 3) return "amber";
  return "green";
}

export function durationLabel(days: number, t: TFunction): string {
  if (days < 60 && days >= 7 && days % 7 === 0) return t("badge.weeks", { count: days / 7 });
  if (days < 14) return t("badge.days", { count: days });
  if (days < 60) return t("badge.weeks", { count: Math.round(days / 7) });
  return t("badge.months", { count: Math.round(days / 30) });
}

export function expiryBadge(
  item: Pick<StockItem, "expiresOn" | "dateKind">,
  today: IsoDate,
  t: TFunction,
  language: Language,
): ExpiryBadge {
  const kind = t(`dateKind.${item.dateKind}`);
  const filled = item.dateKind === "use_by";
  if (item.expiresOn === null) {
    return { tone: "none", filled: false, check: false, label: t("badge.noDate"), caption: "" };
  }
  const days = daysBetween(today, item.expiresOn);
  const when = `${kind} ${relativeDay(item.expiresOn, today, t, language)}`;
  if (days < 0 && !filled) {
    return { tone: "amber", filled: false, check: true, label: t("badge.check"), caption: when };
  }
  if (days < 0) {
    return { tone: "red", filled, check: false, label: t("badge.overdue"), caption: when };
  }
  if (days === 0)
    return { tone: "red", filled, check: false, label: t("badge.today"), caption: kind };
  if (days === 1) {
    return { tone: "amber", filled, check: false, label: t("badge.tomorrow"), caption: kind };
  }
  return {
    tone: expiryTone(days),
    filled,
    check: false,
    label: durationLabel(days, t),
    caption: kind,
  };
}

export type UrgencyGroup = "today" | "next3" | "week" | "later";

export const URGENCY_GROUPS: readonly UrgencyGroup[] = ["today", "next3", "week", "later"];

export function urgencyGroup(expiresOn: IsoDate | null, today: IsoDate): UrgencyGroup {
  if (expiresOn === null) return "later";
  const days = daysBetween(today, expiresOn);
  if (days <= 0) return "today";
  if (days <= 3) return "next3";
  if (days <= 7) return "week";
  return "later";
}

export function byExpiry(a: StockItem, b: StockItem): number {
  if (a.expiresOn !== b.expiresOn) {
    if (a.expiresOn === null) return 1;
    if (b.expiresOn === null) return -1;
    return a.expiresOn < b.expiresOn ? -1 : 1;
  }
  if (a.dateKind !== b.dateKind) return a.dateKind === "use_by" ? -1 : 1;
  return a.names.de.localeCompare(b.names.de);
}

export function groupByUrgency(
  items: readonly StockItem[],
  today: IsoDate,
): Record<UrgencyGroup, StockItem[]> {
  const groups: Record<UrgencyGroup, StockItem[]> = { today: [], next3: [], week: [], later: [] };
  for (const item of [...items].sort(byExpiry)) {
    groups[urgencyGroup(item.expiresOn, today)].push(item);
  }
  return groups;
}

export type ExpiryChip = { days: number | null; label: string };

const CHIP_DAYS = [3, 7, 30, 180] as const;

function chipLabel(days: number, t: TFunction): string {
  if (days === 7) return t("chips.week");
  if (days === 30) return t("chips.month");
  if (days === 180) return t("chips.months6");
  return t("chips.days", { count: days });
}

/** The expiry chips for a predicted shelf life. A prediction between chips gets its own chip first. */
export function expiryChips(predictedDays: number | null, t: TFunction): ExpiryChip[] {
  const chips: ExpiryChip[] = CHIP_DAYS.map((days) => ({ days, label: chipLabel(days, t) }));
  if (predictedDays !== null && !chips.some((chip) => chip.days === predictedDays)) {
    chips.unshift({ days: predictedDays, label: chipLabel(predictedDays, t) });
  }
  chips.push({ days: null, label: t("chips.none") });
  return chips;
}

export function predictedShelfLife(food: FoodChoice, location: Location): number | null {
  return food.predictedDays[location.id] ?? null;
}

export function defaultLocation(food: FoodChoice, locations: readonly Location[]): Location {
  const location =
    locations.find((l) => l.id === food.defaultLocationId) ??
    locations.find((l) => l.kind === food.locationKind) ??
    locations[0];
  if (!location) throw new Error("a household always has at least one location");
  return location;
}

/** A name equal to the text, ignoring case and surrounding spaces. */
export function namedExactly(names: Names, text: string): boolean {
  const wanted = text.trim().toLocaleLowerCase();
  return Object.values(names).some((name) => name.trim().toLocaleLowerCase() === wanted);
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/gh/g, "g");
}

/** Matches both languages and common spellings, so "Jogurt", "Joghurt" and "yogurt" match. */
/**
 * Foods whose name contains the query. When none does, foods whose name is inside the query,
 * longest first, so a typed "Milch vom Bauern" or "Bio-Eier" still offers Milch or Eier.
 */
export function searchFoods<T extends { names: Names }>(foods: readonly T[], query: string): T[] {
  const direct = foods.filter((food) => matchesQuery(food.names, query));
  if (direct.length > 0) return direct;
  const q = fold(query.trim());
  const longest = (food: T) =>
    Math.max(
      ...Object.values(food.names).map((name) => {
        const n = fold(name);
        return n.length >= 3 && q.includes(n) ? n.length : 0;
      }),
    );
  return foods
    .map((food) => ({ food, score: longest(food) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ food }) => food);
}

export function matchesQuery(names: Names, query: string): boolean {
  const q = fold(query.trim());
  if (q === "") return true;
  return Object.values(names).some((name) => fold(name).includes(q));
}
