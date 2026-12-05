import type { components } from "../api/schema";
import type { Language } from "../ui/model";

type Schemas = components["schemas"];
export type ApiMe = Schemas["Me"];
export type ApiHousehold = Schemas["HouseholdDetail"];
export type ApiStats = Schemas["Stats"];
export type ApiStock = Schemas["Stock"];
export type ApiFood = Schemas["FoodOut"];
export type ApiCatalog = Schemas["FoodCatalog"];
export type ApiEvent = Schemas["EventOut"];
export type ApiShoppingEntry = Schemas["ShoppingEntry"];
export type Alias = Schemas["Alias"];
export type Resolution = Schemas["Known"] | Schemas["Suggested"] | Schemas["Unknown"];
export type Command = Schemas["EventOut"]["command"];
export type CommandResult = Schemas["CommandResult"];

/**
 * Everything the app reads from and writes to the server, in the API's own shapes.
 * `map.ts` turns them into the screens' view models. Writes go through the outbox in `sync.ts`.
 */
export interface SpeisData {
  me(): Promise<ApiMe | null>;
  household(householdId: string): Promise<ApiHousehold>;
  stats(householdId: string): Promise<ApiStats>;
  stock(householdId: string): Promise<ApiStock>;
  foods(householdId: string): Promise<ApiCatalog>;
  barcodes(householdId: string): Promise<Alias[]>;
  events(householdId: string, foodId: string): Promise<Schemas["EventPage"]>;
  resolveBarcode(householdId: string, barcode: string): Promise<Resolution>;
  send(householdId: string, commands: Command[]): Promise<CommandResult[]>;
  createInvite(householdId: string): Promise<Schemas["InviteOut"]>;
  previewInvite(code: string): Promise<Schemas["InvitePreview"]>;
  acceptInvite(code: string): Promise<Schemas["HouseholdSummary"]>;
  setLanguage(language: Language): Promise<void>;
  signOut(): Promise<void>;
}
