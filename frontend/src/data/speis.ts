import type {
  Category,
  FoodChoice,
  HistoryEntry,
  Household,
  Invite,
  Language,
  LocationKind,
  Me,
  ScanResult,
  ShoppingItem,
  StockItem,
} from "../ui/model";
import type { StockCommand } from "./stock";

export type NewFood = { id: string; name: string; category: Category; locationKind: LocationKind };

/**
 * Everything the screens read and write. Screens reach it only through the hooks in `queries.ts`.
 * Ids of new things (command ids, food ids, shopping items) come from the caller, so a retry is safe.
 */
export interface SpeisData {
  me(): Promise<Me | null>;
  household(householdId: string): Promise<Household>;
  stock(householdId: string): Promise<StockItem[]>;
  /** Built-in and custom foods, most often added first. */
  foods(householdId: string): Promise<FoodChoice[]>;
  history(householdId: string, foodId: string): Promise<HistoryEntry[]>;
  shopping(householdId: string): Promise<ShoppingItem[]>;
  resolveBarcode(householdId: string, barcode: string): Promise<ScanResult>;
  invite(householdId: string): Promise<Invite>;

  send(householdId: string, command: StockCommand): Promise<void>;
  createFood(householdId: string, food: NewFood): Promise<FoodChoice>;
  addShoppingItem(householdId: string, item: { id: string; name: string }): Promise<void>;
  setShoppingChecked(householdId: string, itemId: string, checked: boolean): Promise<void>;
  setLanguage(language: Language): Promise<void>;
  signOut(): Promise<void>;
}
