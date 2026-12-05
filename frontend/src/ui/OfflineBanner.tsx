import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { usePendingCount } from "../data/queries";
import { Icon } from "./Icon";

function subscribe(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/** "Offline, 2 changes will sync": a strip on top while the phone has no connection. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  const count = usePendingCount();
  if (online) return null;
  return (
    <output className="sticky top-0 z-30 flex min-h-[34px] items-center justify-center gap-2 bg-offline pt-[env(safe-area-inset-top)] text-[13px] font-extrabold text-offline-ink">
      <Icon name="wifiOff" size={16} />
      {count > 0 ? t("flows.offline.pending", { count }) : t("flows.offline.none")}
    </output>
  );
}
