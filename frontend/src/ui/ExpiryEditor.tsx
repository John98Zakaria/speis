import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import { addDays, type DateKind, expiryChips, formatDate, type IsoDate } from "./model";
import { Segmented, useLanguage, useToday } from "./parts";

export type Expiry = { expiresOn: IsoDate | null; dateKind: DateKind };

export function ExpiryEditor({
  value,
  predictedDays,
  hint,
  onChange,
  idPrefix,
}: {
  value: Expiry;
  predictedDays: number | null;
  hint?: string;
  onChange: (value: Expiry) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const picker = useRef<HTMLInputElement>(null);
  const chips = expiryChips(predictedDays, t);
  const chipDate = (days: number | null) => (days === null ? null : addDays(today, days));
  const matched = chips.some((chip) => chipDate(chip.days) === value.expiresOn);
  const chipClass = (on: boolean) =>
    `pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-3.5 text-sm font-bold ${on ? "border-brand-ink bg-brand-ink text-canvas" : "border-line bg-card text-ink"}`;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex items-baseline justify-between">
          <span
            id={`${idPrefix}-label`}
            className="mb-1.5 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3"
          >
            {t("expiry.label")}
          </span>
          {hint && <span className="text-[13px] font-semibold text-ink-2">{hint}</span>}
        </div>
        <div className="mb-2 text-[22px] font-extrabold" aria-live="polite">
          {value.expiresOn ? formatDate(value.expiresOn, language, "short") : t("expiry.none")}
        </div>
        <fieldset
          aria-labelledby={`${idPrefix}-label`}
          className="m-0 min-w-0 border-0 no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4"
        >
          {chips.map((chip) => {
            const on = chipDate(chip.days) === value.expiresOn;
            return (
              <button
                key={chip.days ?? "none"}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...value, expiresOn: chipDate(chip.days) })}
                className={chipClass(on)}
              >
                {chip.label}
              </button>
            );
          })}
          <span className="relative shrink-0">
            <button
              type="button"
              aria-pressed={!matched}
              onClick={() => {
                try {
                  picker.current?.showPicker();
                } catch {
                  picker.current?.focus();
                }
              }}
              className={chipClass(!matched)}
            >
              <Icon name="calendar" size={16} />
              {t("expiry.pick")}
            </button>
            <input
              ref={picker}
              type="date"
              tabIndex={-1}
              aria-label={t("expiry.pick")}
              min={addDays(today, -30)}
              value={value.expiresOn ?? ""}
              onChange={(event) => onChange({ ...value, expiresOn: event.target.value || null })}
              className="pointer-events-none absolute inset-0 opacity-0"
            />
          </span>
        </fieldset>
      </div>
      <Segmented
        label={t("expiry.kindLabel")}
        size="lg"
        value={value.dateKind}
        onChange={(dateKind) => onChange({ ...value, dateKind })}
        options={[
          {
            value: "best_before",
            label: (
              <>
                <Icon name="eye" size={16} />
                {t("expiry.bestBefore")}
              </>
            ),
          },
          {
            value: "use_by",
            className: "!text-danger-ink",
            label: (
              <>
                <Icon name="warn" size={16} />
                {t("expiry.useBy")}
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
