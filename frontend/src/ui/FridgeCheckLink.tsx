import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

export function FridgeCheckLink({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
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
