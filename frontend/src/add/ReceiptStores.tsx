import { useTranslation } from "react-i18next";
import type { Language } from "../ui/model";

type ReceiptStore = { name: string; logo?: string } & (
  | { key: "kaufland"; byEmail: false }
  | { key: "rewe" | "nahkauf" | "edeka" | "wolt"; byEmail: true }
);

/**
 * The stores whose PDF receipts the backend parses, keyed like `PARSERS` in `receipts/stores.py`.
 * A store without a logo shows its name. `byEmail`: the store mails the eBon, so it can be
 * forwarded to the household's receipt address. Kaufland keeps it in its app. Wolt counts only
 * for Wolt Market orders: the backend drops a restaurant's receipt.
 */
export const RECEIPT_STORES: readonly ReceiptStore[] = [
  { key: "kaufland", name: "Kaufland", logo: "/stores/kaufland.svg", byEmail: false },
  { key: "rewe", name: "REWE", logo: "/stores/rewe.svg", byEmail: true },
  { key: "nahkauf", name: "Nahkauf", logo: "/stores/nahkauf.svg", byEmail: true },
  { key: "edeka", name: "EDEKA", logo: "/stores/edeka.svg", byEmail: true },
  { key: "wolt", name: "Wolt Market", logo: "/stores/wolt.svg", byEmail: true },
];

/** The stores whose receipts the backend reads from a photo or screenshots, in `PHOTO_PARSERS`
 * order. */
export const PHOTO_STORES = ["Aldi", "REWE", "EDEKA"] as const;

/** The stores that mail their eBon, each with a forwarding guide on the Household screen. */
export const EMAIL_STORES = RECEIPT_STORES.filter(
  (store): store is Extract<ReceiptStore, { byEmail: true }> => store.byEmail,
);

/** A store by its name, with its logo where Speis has one: Aldi is read only from a photo. */
export function storeByName(name: string): { name: string; logo?: string } {
  if (name === "Aldi") return { name, logo: "/stores/aldi.svg" };
  return RECEIPT_STORES.find((store) => store.name === name) ?? { name };
}

/** "REWE" for the backend's store key `rewe`. */
export function storeName(key: string): string {
  return RECEIPT_STORES.find((store) => store.key === key)?.name ?? key;
}

/** "Kaufland und REWE": the stores as one phrase, for a message. */
export function storeList(language: Language, stores: readonly string[]) {
  return new Intl.ListFormat(language, { type: "conjunction" }).format(stores);
}

/** A store's logo, or its name where Speis has no logo. */
export function StoreLogo({ store }: { store: { name: string; logo?: string } }) {
  return store.logo ? (
    <img
      src={store.logo}
      alt={store.name}
      title={store.name}
      className="h-5 w-auto rounded-[4px]"
    />
  ) : (
    <span className="flex h-5 items-center rounded-[4px] bg-chip px-1 text-[11px] font-extrabold text-chip-ink">
      {store.name}
    </span>
  );
}

export function ReceiptStores() {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={t("add.receipt.stores")}
      className="m-0 flex list-none items-center gap-1.5 p-0"
    >
      {RECEIPT_STORES.map((store) => (
        <li key={store.name} className="flex">
          <StoreLogo store={store} />
        </li>
      ))}
    </ul>
  );
}
