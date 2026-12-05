import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Icon, type IconName } from "./Icon";

/** What an empty household sees: the two ways in, and one button that takes them. */
export function FirstRun({ householdId, title }: { householdId: string; title: string }) {
  const { t } = useTranslation();
  const ways: { icon: IconName; title: string; body: string }[] = [
    { icon: "scan", title: t("firstRun.scanTitle"), body: t("firstRun.scanBody") },
    { icon: "leaf", title: t("firstRun.tapTitle"), body: t("firstRun.tapBody") },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 px-3 pt-5 text-center">
        <span className="flex size-[104px] items-center justify-center rounded-full bg-brand-soft text-brand">
          <Icon name="basket" size={52} strokeWidth={1.6} />
        </span>
        <h1 className="m-0 text-[28px] font-extrabold leading-[1.15]">{title}</h1>
        <p className="m-0 max-w-[320px] text-base text-ink-2">{t("firstRun.body")}</p>
      </div>
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl bg-card p-0">
        {ways.map((way) => (
          <li
            key={way.icon}
            className="flex items-start gap-3 border-divider border-t px-3.5 py-3 first:border-t-0"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
              <Icon name={way.icon} size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-extrabold">{way.title}</span>
              <span className="block text-sm font-semibold text-ink-2">{way.body}</span>
            </span>
          </li>
        ))}
      </ul>
      <Link
        to="/h/$householdId/add"
        params={{ householdId }}
        className="pressable flex min-h-[58px] items-center justify-center gap-2.5 rounded-[18px] bg-brand text-lg font-extrabold text-white no-underline shadow-[0_6px_16px_rgba(31,77,54,.25)]"
      >
        <Icon name="scan" size={22} />
        {t("firstRun.button")}
      </Link>
    </div>
  );
}
