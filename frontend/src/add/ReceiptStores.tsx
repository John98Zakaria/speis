import { useTranslation } from "react-i18next";
import type { Language } from "../ui/model";

/** The stores whose PDF receipts the backend parses, in `receipts/stores.py` order. */
const RECEIPT_STORES = [
  { name: "Kaufland", logo: "/stores/kaufland.svg" },
  { name: "REWE", logo: "/stores/rewe.svg" },
] as const;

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
