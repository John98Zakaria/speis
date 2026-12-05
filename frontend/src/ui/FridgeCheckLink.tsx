import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useStock } from "../data/queries";
import { Icon } from "./Icon";

export function FridgeCheckLink({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const stock = useStock(householdId).data;
  if (!stock?.length) return null;
  return (
    <Link
      to="/h/$householdId/check"
      params={{ householdId }}
      className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-soft px-3.5 text-sm font-extrabold text-brand-ink no-underline"
    >
      <Icon name="fridgeCheck" size={18} />
      {t("check.title")}
    </Link>
  );
}
