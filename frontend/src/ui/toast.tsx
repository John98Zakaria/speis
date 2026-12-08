import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../data/queries";
import type { Command } from "../data/speis";
import { Icon } from "./Icon";

type Toast = {
  id: number;
  message: string;
  /** An error is red with a warning sign, so a failure never looks like a success. */
  tone?: "error";
  undo?: () => void;
  /** Runs when the toast goes away without an undo: the deferred half of a destructive action. */
  commit?: () => void;
};

const ToastContext = createContext<(toast: Omit<Toast, "id">) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [toast, setToast] = useState<Toast | null>(null);
  const waiting = useRef<Toast | null>(null);
  const settle = useCallback(() => {
    const pending = waiting.current;
    waiting.current = null;
    pending?.commit?.();
  }, []);
  const show = useCallback(
    (next: Omit<Toast, "id">) => {
      settle();
      const shown = { ...next, id: Date.now() };
      waiting.current = shown;
      setToast(shown);
    },
    [settle],
  );
  const dismiss = useCallback(() => {
    settle();
    setToast(null);
  }, [settle]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, 5000);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && settle();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", settle);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", settle);
    };
  }, [settle]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 z-50 mx-auto flex max-w-md justify-center px-4"
        style={{ bottom: "calc(var(--toast-offset, 104px) + env(safe-area-inset-bottom))" }}
      >
        {toast && (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto relative flex min-h-14 w-full items-center gap-2.5 overflow-hidden rounded-2xl py-1.5 pr-1.5 pl-4 text-[15px] font-bold shadow-[0_8px_20px_rgba(30,38,33,.3)] motion-safe:animate-[toast-in_160ms_ease-out] ${
              toast.tone === "error"
                ? "bg-danger text-white"
                : "bg-[#1e2621] text-white dark:bg-[#edeae2] dark:text-[#1e2621]"
            }`}
          >
            <Icon
              name={toast.tone === "error" ? "warn" : "check"}
              size={20}
              className={
                toast.tone === "error"
                  ? "shrink-0 text-white"
                  : "shrink-0 text-[#9fd3b4] dark:text-[#2e6a4c]"
              }
            />
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  waiting.current = null;
                  toast.undo?.();
                  setToast(null);
                }}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-extrabold text-[#9fd3b4] dark:text-[#1f4d36]"
              >
                <Icon name="undo" size={18} />
                {t("common.undo")}
              </button>
            )}
            <span
              aria-hidden="true"
              className={`absolute inset-x-0 bottom-0 h-[3px] origin-left animate-[toast-progress_5s_linear_forwards] ${
                toast.tone === "error" ? "bg-white/60" : "bg-[#9fd3b4] dark:bg-[#2e6a4c]"
              }`}
            />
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
  const { send, undo } = useCommands(householdId);
  const toast = useToast();
  return useCallback(
    (next: Command, message: string) => {
      send(next);
      toast({ message, undo: () => undo(next.id) });
    },
    [send, undo, toast],
  );
}
