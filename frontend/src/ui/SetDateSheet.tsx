import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sheet } from "../add/FoodSearch";
import { Icon } from "./Icon";
import {
  addDays,
  type DateKind,
  daysBetween,
  durationLabel,
  formatDate,
  type IsoDate,
  monthGrid,
} from "./model";
import { Segmented, useLanguage, useToday } from "./parts";

export type DateChoice = { expiresOn: IsoDate; dateKind: DateKind };

/**
 * "What does the package say?": a typed date for one item. Opening it is always optional; an
 * estimate stays until someone saves a real date here.
 */
export function SetDateSheet({
  name,
  current,
  estimated,
  onSave,
  onClose,
}: {
  name: string;
  current: { expiresOn: IsoDate | null; dateKind: DateKind };
  estimated: boolean;
  onSave: (choice: DateChoice) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const [picked, setPicked] = useState<IsoDate>(current.expiresOn ?? today);
  const [dateKind, setDateKind] = useState<DateKind>(current.dateKind);
  const [month, setMonth] = useState<IsoDate>(`${picked.slice(0, 7)}-01`);
  const grid = monthGrid(month);
  const monthName = new Intl.DateTimeFormat(language, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}T00:00:00Z`));
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const shift = (months: number) => {
    const [y, m] = month.split("-").map(Number);
    const next = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1 + months, 1));
    setMonth(next.toISOString().slice(0, 10));
  };
  const pick = (date: IsoDate) => {
    setPicked(date);
    setMonth(`${date.slice(0, 7)}-01`);
  };
  const quick = [
    { label: t("flows.setDate.today"), date: today },
    { label: t("flows.setDate.plus2"), date: addDays(today, 2) },
    { label: t("flows.setDate.week"), date: addDays(today, 7) },
  ];
  const estimate =
    estimated && current.expiresOn
      ? t("flows.setDate.estimate", {
          name,
          when: `~ ${durationLabel(Math.max(0, daysBetween(today, current.expiresOn)), t)}`,
          date: formatDate(current.expiresOn, language, "short"),
        })
      : current.expiresOn
        ? t("flows.setDate.now", { name, date: formatDate(current.expiresOn, language, "short") })
        : name;

  return (
    <Sheet label={t("flows.setDate.title")} onClose={onClose}>
      <div className="flex flex-col gap-[13px] overflow-y-auto">
        <div>
          <h2 className="m-0 text-[21px] font-extrabold leading-tight">
            {t("flows.setDate.title")}
          </h2>
          <p className="mt-1 mb-0 text-sm font-semibold text-ink-2">{estimate}</p>
        </div>
        <div className="flex gap-1.5">
          {quick.map((chip) => (
            <button
              key={chip.date}
              type="button"
              aria-pressed={picked === chip.date}
              onClick={() => pick(chip.date)}
              className={`pressable inline-flex min-h-10 items-center rounded-full border-[1.5px] px-3.5 text-sm font-bold ${picked === chip.date ? "border-brand-ink bg-brand-ink text-canvas" : "border-line bg-card text-ink"}`}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <div className="rounded-2xl bg-card px-2.5 pt-2.5 pb-2">
          <div className="flex items-center justify-between px-0.5 pb-1">
            <button
              type="button"
              aria-label={t("flows.setDate.prevMonth")}
              onClick={() => shift(-1)}
              className="pressable flex h-9 w-11 items-center justify-center rounded-xl text-ink-3"
            >
              <Icon name="back" size={18} />
            </button>
            <span className="text-[15px] font-extrabold" aria-live="polite">
              {monthName}
            </span>
            <button
              type="button"
              aria-label={t("flows.setDate.nextMonth")}
              onClick={() => shift(1)}
              className="pressable flex h-9 w-11 items-center justify-center rounded-xl text-ink-3"
            >
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
          <div className="grid grid-cols-7 justify-items-center gap-0.5">
            {grid.slice(0, 7).map((day) => (
              <span
                key={`wd-${day}`}
                aria-hidden="true"
                className="flex h-5 items-center text-[11px] font-extrabold uppercase text-ink-2"
              >
                {weekday
                  .format(new Date(`${day}T00:00:00Z`))
                  .replace(".", "")
                  .slice(0, 2)}
              </span>
            ))}
            {grid.map((day) => {
              const inMonth = day.slice(0, 7) === month.slice(0, 7);
              const on = day === picked;
              const past = day < today;
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  aria-label={formatDate(day, language, "long")}
                  onClick={() => pick(day)}
                  className={`flex size-10 items-center justify-center rounded-full text-[15px] font-bold ${on ? "bg-brand-ink text-canvas" : day === today ? "text-brand-ink shadow-[inset_0_0_0_1.5px_var(--color-brand)]" : past || !inMonth ? "text-ink-2 opacity-70" : "text-ink"} ${inMonth ? "" : "invisible"}`}
                >
                  {Number(day.slice(8))}
                </button>
              );
            })}
          </div>
        </div>
        <Segmented
          label={t("expiry.kindLabel")}
          size="lg"
          value={dateKind}
          onChange={setDateKind}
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
        <button
          type="button"
          onClick={() => onSave({ expiresOn: picked, dateKind })}
          className="pressable flex min-h-14 items-center justify-center gap-2.5 rounded-[18px] bg-brand text-[17px] font-extrabold text-white"
        >
          {t("flows.setDate.save", { date: formatDate(picked, language, "short") })}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="-mt-2 -mb-1 min-h-11 self-center rounded-xl px-2 text-sm font-extrabold text-brand-ink"
        >
          {estimated ? t("flows.setDate.keep") : t("common.cancel")}
        </button>
      </div>
    </Sheet>
  );
}
