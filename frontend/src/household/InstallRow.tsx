import { useState } from "react";
import { useTranslation } from "react-i18next";
import { currentDevice, useInstall } from "../pwa/install";
import { Icon } from "../ui/Icon";

/** Install Speis, for someone who skipped it during the welcome steps. Shown while Chrome offers it. */
export function InstallRow() {
  const { t } = useTranslation();
  const { canPrompt, install } = useInstall();
  const [busy, setBusy] = useState(false);
  if (!canPrompt || currentDevice().standalone) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await install();
        setBusy(false);
      }}
      className="pressable flex min-h-[64px] items-center gap-3 rounded-2xl bg-card px-4 text-left text-ink disabled:opacity-60"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
        <Icon name="down" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-extrabold">{t("flows.install.title")}</span>
        <span className="block text-xs font-semibold text-ink-2">{t("flows.install.hint")}</span>
      </span>
      <span className="rounded-full bg-brand-soft px-3 py-1.5 text-sm font-extrabold text-brand-ink">
        {t("flows.welcome.home.install")}
      </span>
    </button>
  );
}
