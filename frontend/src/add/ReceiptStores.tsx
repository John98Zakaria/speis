import { useTranslation } from "react-i18next";
import type { Language } from "../ui/model";

/**
 * The stores whose PDF receipts the backend parses, keyed like `PARSERS` in `receipts/stores.py`.
 * `byEmail`: the store mails the eBon, so it can be forwarded to the household's receipt address.
 * Kaufland keeps it in its app.
 */
export const RECEIPT_STORES = [
  { key: "kaufland", name: "Kaufland", logo: "/stores/kaufland.svg", byEmail: false },
  { key: "rewe", name: "REWE", logo: "/stores/rewe.svg", byEmail: true },
] as const;

type ReceiptStore = (typeof RECEIPT_STORES)[number];

/** The stores that mail their eBon, each with a forwarding guide on the Household screen. */
export const EMAIL_STORES = RECEIPT_STORES.filter(
  (store): store is Extract<ReceiptStore, { byEmail: true }> => store.byEmail,
);

/** "REWE" for the backend's store key `rewe`. */
export function storeName(key: string): string {
  return RECEIPT_STORES.find((store) => store.key === key)?.name ?? key;
}

/** "Kaufland und REWE": the stores as one phrase, for a message. */
export function storeList(language: Language) {
  return new Intl.ListFormat(language, { type: "conjunction" }).format(
    RECEIPT_STORES.map((store) => store.name),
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
          <img
            src={store.logo}
            alt={store.name}
            title={store.name}
            className="h-5 w-auto rounded-[4px]"
          />
        </li>
      ))}
    </ul>
  );
}
