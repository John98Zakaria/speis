import { useTranslation } from "react-i18next";
import { localDate } from "../data/map";
import { useThrowAwayReceipt } from "../data/queries";
import { SMALL_BUTTON, useServerChange } from "../household/parts";
import { Icon } from "../ui/Icon";
import type { WaitingReceipt } from "../ui/model";
import { relativeDay } from "../ui/model";
import { useLanguage, useToday } from "../ui/parts";
import { useToast } from "../ui/toast";
import { storeName } from "./ReceiptStores";

/** "REWE receipt, arrived today, 14 items": one card per receipt that arrived by email, newest
 * first, until someone reviews it or throws it away. */
export function WaitingReceipts({
  receipts,
  householdId,
  onReview,
}: {
  receipts: readonly WaitingReceipt[];
  householdId: string;
  onReview: (receipt: WaitingReceipt) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const toast = useToast();
  const change = useServerChange();
  const throwAway = useThrowAwayReceipt(householdId);
  if (receipts.length === 0) return null;
  const discard = async (id: string) => {
    if (await change(() => throwAway(id))) toast({ message: t("add.waiting.thrownAway") });
  };
  return (
    <section aria-label={t("add.waiting.label")} className="flex flex-col gap-2">
      {receipts.map((receipt) => {
        const title = t("add.waiting.title", { store: storeName(receipt.store) });
        const when = relativeDay(localDate(receipt.receivedAt), today, t, language);
        return (
          <article
            key={receipt.id}
            aria-label={title}
            className="flex flex-col gap-2.5 rounded-2xl bg-card p-3.5 text-ink"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                <Icon name="receipt" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-extrabold">{title}</span>
                <span className="block text-[13px] font-semibold text-ink-2">
                  {t("add.waiting.arrived", { when })} ·{" "}
                  {t("add.waiting.items", { count: receipt.lines })}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" onClick={() => onReview(receipt)} className={SMALL_BUTTON}>
                <Icon name="eye" size={16} />
                {t("add.waiting.review")}
              </button>
              <button
                type="button"
                onClick={() => void discard(receipt.id)}
                className="pressable ml-auto inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-extrabold text-danger-ink"
              >
                <Icon name="bin" size={16} />
                {t("add.waiting.throwAway")}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
