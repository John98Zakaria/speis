import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

/** The gear on Eat soon: the household, its people and places, and the app settings. */
export function SettingsLink({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/h/$householdId/settings"
      params={{ householdId }}
      aria-label={t("recipes.settings")}
      className="pressable -my-1.5 -mr-2 inline-flex size-11 items-center justify-center rounded-full text-ink-3"
    >
      <Icon name="gear" size={22} strokeWidth={1.7} />
    </Link>
  );
}

export function BackHome({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <button
      type="button"
      aria-label={t("recipes.backHome")}
      onClick={() =>
        canGoBack
          ? router.history.back()
          : void router.navigate({ to: "/h/$householdId", params: { householdId } })
      }
      className="pressable flex size-11 shrink-0 items-center justify-center rounded-full bg-track text-ink-3"
    >
      <Icon name="back" size={22} />
    </button>
  );
}
