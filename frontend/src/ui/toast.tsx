import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { newId, useStockCommand } from "../data/queries";
import type { StockCommand } from "../data/stock";
import { Icon } from "./Icon";

type Toast = { id: number; message: string; undo?: () => void };

const ToastContext = createContext<(toast: Omit<Toast, "id">) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((next: Omit<Toast, "id">) => setToast({ ...next, id: Date.now() }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 z-50 mx-auto flex max-w-md justify-center px-4"
        style={{ bottom: "calc(var(--toast-offset, 96px) + env(safe-area-inset-bottom))" }}
      >
        {toast && (
          <div
            key={toast.id}
            className="pointer-events-auto flex min-h-12 w-full items-center gap-3 rounded-2xl bg-[#1e2621] py-1.5 pr-1.5 pl-4 text-[15px] font-bold text-white shadow-[0_8px_24px_rgba(0,0,0,.25)] motion-safe:animate-[toast-in_160ms_ease-out] dark:bg-[#edeae2] dark:text-[#1e2621]"
          >
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-extrabold text-[#9fd3b4] dark:text-[#1f4d36]"
              >
                <Icon name="undo" size={18} />
                {t("common.undo")}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

/** Sends a stock command and offers to undo it for five seconds. */
export function useUndoable(householdId: string) {
  const { mutate } = useStockCommand(householdId);
  const toast = useToast();
  return useCallback(
    (next: StockCommand, message: string) => {
      mutate(next);
      toast({
        message,
        undo: () => mutate({ type: "undo", id: newId(), commandId: next.id }),
      });
    },
    [mutate, toast],
  );
}
