import { useState } from "react";
import { useTranslation } from "react-i18next";
import { localDate } from "../data/map";
import { useThrowAwayReceipt, useWaitingReceipts } from "../data/queries";
import { SMALL_BUTTON, useServerChange } from "../household/parts";
import { Icon } from "../ui/Icon";
import type { WaitingReceipt } from "../ui/model";
import { relativeDay } from "../ui/model";
import { useLanguage, useToday } from "../ui/parts";
import { useToast } from "../ui/toast";
import { storeName } from "./ReceiptStores";
import { hideReceipt, type NotNow, shownReceipts } from "./waiting";

const notNowKey = (householdId: string) => `speis.waiting.notNow.${householdId}`;

function readNotNow(householdId: string): NotNow | null {
  try {
    const saved = localStorage.getItem(notNowKey(householdId));
    return saved ? (JSON.parse(saved) as NotNow) : null;
  } catch {
    return null;
  }
}

function saveNotNow(householdId: string, notNow: NotNow) {
  try {
    localStorage.setItem(notNowKey(householdId), JSON.stringify(notNow));
  } catch {
    // Without storage the card comes back on the next visit, which is harmless.
  }
}

/** The waiting receipts this phone shows, and what each card's buttons do. */
export function useWaitingCards(householdId: string) {
  const { t } = useTranslation();
  const toast = useToast();
  const change = useServerChange();
  const receipts = useWaitingReceipts(householdId).data ?? [];
  const throwAway = useThrowAwayReceipt(householdId);
  const [notNow, setNotNow] = useState(() => readNotNow(householdId));
  return {
    shown: shownReceipts(receipts, notNow),
    notNow: (id: string) => {
      const next = hideReceipt(receipts, id, notNow);
      saveNotNow(householdId, next);
      setNotNow(next);
    },
    throwAway: async (id: string) => {
      if (await change(() => throwAway(id))) toast({ message: t("add.waiting.thrownAway") });
    },
  };
}

/** "REWE receipt, arrived today, 14 items": one card per receipt that arrived by email. */
export function WaitingReceipts({
  cards,
  onReview,
}: {
  cards: ReturnType<typeof useWaitingCards>;
  onReview: (receipt: WaitingReceipt) => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  if (cards.shown.length === 0) return null;
  return (
    <section aria-label={t("add.waiting.label")} className="flex flex-col gap-2">
      {cards.shown.map((receipt) => {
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
                onClick={() => cards.notNow(receipt.id)}
                className="pressable min-h-11 rounded-xl px-2.5 text-sm font-extrabold text-ink-2"
              >
                {t("add.waiting.notNow")}
              </button>
              <button
                type="button"
                onClick={() => void cards.throwAway(receipt.id)}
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
