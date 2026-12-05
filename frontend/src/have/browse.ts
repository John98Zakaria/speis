import type { Category } from "../ui/model";

/** The catalog's category order, which is also the order of the inventory groups. */
export const CATEGORY_ORDER: readonly Category[] = [
  "dairy",
  "cheese",
  "meat",
  "fish",
  "vegetables",
  "fruit",
  "bread",
  "frozen",
  "leftovers",
  "pantry",
  "spreads",
  "sauces",
  "snacks",
  "drinks",
];

const RECENT = 3;
const key = (householdId: string) => `speis.have.recent.${householdId}`;

/** The foods this phone asked about last, newest first. Lost storage only loses the chips. */
export function recentSearches(householdId: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(householdId)) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberSearch(householdId: string, foodId: string): void {
  const next = [foodId, ...recentSearches(householdId).filter((id) => id !== foodId)];
  try {
    localStorage.setItem(key(householdId), JSON.stringify(next.slice(0, RECENT)));
  } catch {
    return;
  }
}
