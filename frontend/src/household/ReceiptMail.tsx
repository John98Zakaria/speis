import { useTranslation } from "react-i18next";
import { RECEIPT_STORES } from "../add/ReceiptStores";
import { useMe, useReceiptAddress } from "../data/queries";
import { Icon } from "../ui/Icon";
import { SectionTitle } from "../ui/parts";
import { useToast } from "../ui/toast";
import { SMALL_BUTTON, useServerChange } from "./parts";

/** The household's receipt address, and how to forward an eBon there. Hidden while the server
 * has receipts by email turned off. */
export function ReceiptMail({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const change = useServerChange();
  const email = useMe().data?.email;
  const { address, replace } = useReceiptAddress(householdId);
  if (!address || !email) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast({ message: t("household.receiptMail.copied") });
    } catch {
      toast({ message: t("household.copyFailed") });
    }
  };
  const renew = async () => {
    if (await change(() => replace.mutateAsync())) {
      toast({ message: t("household.receiptMail.replaced") });
    }
  };

  return (
    <section className="flex flex-col gap-1.5">
      <SectionTitle>{t("household.receiptMail.title")}</SectionTitle>
      <div className="overflow-hidden rounded-2xl bg-card">
        <div className="flex flex-col gap-2.5 px-3.5 py-3">
          <span>
            <span className="block text-[13px] font-bold text-ink-2">
              {t("household.receiptMail.address")}
            </span>
            <span className="block break-all text-lg font-extrabold">{address}</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy()} className={SMALL_BUTTON}>
              <Icon name="copy" size={16} />
              {t("household.copy")}
            </button>
            <button
              type="button"
              disabled={replace.isPending}
              onClick={() => void renew()}
              className={SMALL_BUTTON}
            >
              <Icon name="undo" size={16} />
              {t("household.receiptMail.newAddress")}
            </button>
          </div>
          <p className="m-0 text-[13px] font-semibold text-ink-2">
            {t("household.receiptMail.hint", { email })}
          </p>
        </div>
        <ul className="m-0 list-none p-0">
          {RECEIPT_STORES.map((store) => (
            <li
              key={store.key}
              className="flex items-start gap-3 border-divider border-t px-3.5 py-3"
            >
              <img src={store.logo} alt={store.name} className="mt-0.5 h-5 w-auto rounded-[4px]" />
              <span className="min-w-0 flex-1 text-[13px] font-semibold">
                {t(`household.receiptMail.guide.${store.key}`)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
