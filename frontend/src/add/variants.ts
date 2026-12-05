import { useMemo } from "react";
import { normalizeVariant } from "../data/apply";
import { useBarcodeLinks, useStock } from "../data/queries";

/**
 * The Sorte chips for a food: the varieties the household already uses first, then the
 * catalog's suggestions not among them, each once.
 */
export function variantChips(
  used: readonly (string | null | undefined)[],
  suggested: readonly string[],
): string[] {
  const chips: string[] = [];
  for (const text of [...used, ...suggested]) {
    const variant = normalizeVariant(text);
    if (variant && !chips.includes(variant)) chips.push(variant);
  }
  return chips;
}

/**
 * The household uses a variety when a lot in stock or a linked barcode has it. `suggested` is the
 * food's catalog list, which the caller already holds.
 */
export function useVariantChips(
  householdId: string,
  foodId: string,
  suggested: readonly string[],
): string[] {
  const stock = useStock(householdId).data;
  const links = useBarcodeLinks(householdId);
  return useMemo(
    () =>
      variantChips(
        [
          ...(stock ?? []).filter((item) => item.foodId === foodId).map((item) => item.variant),
          ...links.filter((link) => link.food_id === foodId).map((link) => link.variant),
        ],
        suggested,
      ),
    [stock, links, foodId, suggested],
  );
}
