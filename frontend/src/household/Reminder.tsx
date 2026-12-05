import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMe, useUpdateMe } from "../data/queries";
import { Icon } from "../ui/Icon";
import { SectionTitle } from "../ui/parts";

function permission(): NotificationPermission | "unsupported" {
  return "Notification" in window ? Notification.permission : "unsupported";
}

/** When the daily reminder arrives, and this phone's permission to show it. */
export function Reminder() {
  const { t } = useTranslation();
  const me = useMe().data;
  const updateMe = useUpdateMe();
  const [allowed, setAllowed] = useState(permission);
  if (!me) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <SectionTitle>{t("flows.reminder.title")}</SectionTitle>
      <div className="overflow-hidden rounded-2xl bg-card">
        <label className="flex min-h-14 items-center gap-3 px-3.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
            <Icon name="bell" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">{t("flows.reminder.at")}</span>
            <span className="block text-xs font-semibold text-ink-2">
              {t("flows.reminder.hint")}
            </span>
          </span>
          <input
            type="time"
            value={me.digestTime}
            onChange={(event) => {
              if (event.target.value) void updateMe({ digest_time: event.target.value });
            }}
            className="h-11 rounded-xl border-[1.5px] border-line bg-card px-2 text-base font-bold text-ink outline-none focus:border-brand"
          />
        </label>
        {allowed === "default" && (
          <button
            type="button"
            onClick={() => void Notification.requestPermission().then(setAllowed)}
            className="pressable flex min-h-12 w-full items-center justify-center border-divider border-t text-sm font-extrabold text-brand-ink"
          >
            {t("flows.reminder.allow")}
          </button>
        )}
        {allowed === "denied" && (
          <p className="m-0 border-divider border-t px-3.5 py-2.5 text-[13px] font-semibold text-ink-2">
            {t("flows.reminder.blocked")}
          </p>
        )}
      </div>
    </section>
  );
}
