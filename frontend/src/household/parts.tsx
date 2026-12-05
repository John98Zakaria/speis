import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../data/api";
import { Icon } from "../ui/Icon";
import { useToast } from "../ui/toast";

export const ROW =
  "flex min-h-14 items-center gap-3 border-divider border-t px-3.5 first:border-t-0";
export const SMALL_BUTTON =
  "pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-soft px-3.5 text-sm font-extrabold text-brand-ink disabled:opacity-50";

const KNOWN_ERRORS = [
  "last_owner",
  "only_household",
  "location_not_empty",
  "last_location",
] as const;
type KnownError = (typeof KNOWN_ERRORS)[number];

function isKnown(detail: string | null): detail is KnownError {
  return KNOWN_ERRORS.some((code) => code === detail);
}

/** Runs a server change and says in one line what went wrong, in kitchen words. */
export function useServerChange() {
  const { t } = useTranslation();
  const toast = useToast();
  return async (change: () => Promise<unknown>, onError?: () => void): Promise<boolean> => {
    try {
      await change();
      return true;
    } catch (error) {
      onError?.();
      const detail = error instanceof ApiError ? error.detail : null;
      toast({
        message: isKnown(detail)
          ? t(`household.errors.${detail}`)
          : error instanceof ApiError
            ? t("household.errors.failed")
            : t("household.errors.offline"),
      });
      return false;
    }
  };
}

/** One text field with save and cancel, for naming a household or a location. */
export function NameForm({
  label,
  initial = "",
  placeholder,
  submitLabel,
  onSubmit,
  onCancel,
  children,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<unknown>;
  onCancel?: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    await onSubmit(trimmed);
    setBusy(false);
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2.5 py-3">
      <label className="flex h-[50px] items-center rounded-[14px] border border-line bg-canvas px-3.5 focus-within:border-brand">
        <span className="sr-only">{label}</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={placeholder}
          maxLength={60}
          // biome-ignore lint/a11y/noAutofocus: the field opens because the person asked to type
          autoFocus
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent text-base font-semibold text-ink outline-none placeholder:text-ink-2"
        />
      </label>
      {children}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!name.trim() || busy}
          className="pressable inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand px-4 font-extrabold text-white disabled:opacity-50"
        >
          <Icon name="check" size={18} />
          {submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="pressable min-h-11 rounded-xl px-4 font-extrabold text-ink-3"
          >
            {t("common.cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
