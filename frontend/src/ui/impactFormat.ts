import type { Language } from "./model";

export function formatMoney(
  cents: number,
  currency: string,
  language: Language,
  estimated = true,
): string {
  const formatted = new Intl.NumberFormat(language === "de" ? "de-DE" : "en-IE", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
  return estimated ? `~${formatted}` : formatted;
}

/** Formats a wasted amount with consistent tilde-before-minus ordering: `~−€0.89` or exact `−€0.89`. */
export function formatWastedMoney(
  cents: number,
  currency: string,
  language: Language,
  estimated = true,
): string {
  const formatted = formatMoney(cents, currency, language, false);
  return estimated ? `~−${formatted}` : `−${formatted}`;
}

export function formatGrams(grams: number, language: Language, estimated = true): string {
  const locale = language === "de" ? "de-DE" : "en-US";
  const prefix = estimated ? "~" : "";
  if (grams >= 1000) {
    const kg = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(grams / 1000);
    return `${prefix}${kg} kg`;
  }
  return `${prefix}${Math.round(grams)} g`;
}

export function formatLiters(liters: number, language: Language): string {
  const locale = language === "de" ? "de-DE" : "en-US";
  return `${new Intl.NumberFormat(locale).format(Math.round(liters))} L`;
}

/** Average passenger car emits ~200 g CO₂e/km (UBA Germany). */
export function co2ToCarKm(co2eGrams: number): number {
  return Math.max(1, Math.round(co2eGrams / 200));
}
