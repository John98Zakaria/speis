import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ExpiryEditor } from "../ui/ExpiryEditor";
import { Icon } from "../ui/Icon";
import { durationLabel, formatDate, type Location, predictedShelfLife } from "../ui/model";
import { Segmented, Tile, useLanguage, useName } from "../ui/parts";
import type { Draft, DraftEdit } from "./unpack";

/** The form for one item, from a scan or a receipt line. `actions` is its bottom bar. */
export function DraftForm({
  draft,
  locations,
  hint,
  bump = 0,
  onEdit,
  onNotThis,
  actions,
}: {
  draft: Draft;
  locations: readonly Location[];
  /** What the item was read as, when not a product name: a receipt line. */
  hint?: string;
  bump?: number;
  onEdit: (edit: DraftEdit) => void;
  onNotThis: () => void;
  actions: ReactNode;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const predictedDays = predictedShelfLife(draft.food, draft.location);
  const foodName = name(draft.food.names);

  return (
    <>
      <div className="flex items-center gap-3.5">
        <span className="relative">
          <Tile name={foodName} tile={draft.food.tile} size="xl" />
          {draft.units > 1 && (
            <span
              key={bump}
              className="absolute -top-1.5 -right-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-extrabold text-white motion-safe:animate-[toast-in_160ms_ease-out]"
            >
              ×{draft.units}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 break-words hyphens-auto text-xl font-extrabold leading-tight">
            {foodName}
          </span>
          <span className="block truncate text-[13px] font-semibold text-ink-2">
            {draft.productName ?? hint ?? t(`category.${draft.food.category}`)}
          </span>
          <button
            type="button"
            onClick={onNotThis}
            className="-ml-1 min-h-8 rounded-lg px-1 text-sm font-extrabold text-brand-ink"
          >
            {t("add.notThis")}
          </button>
        </span>
        <fieldset
          aria-label={t("add.units")}
          className="m-0 min-w-0 border-0 flex items-center rounded-full bg-track p-0.5"
        >
          <button
            type="button"
            aria-label={t("add.fewer")}
            disabled={draft.units <= 1}
            onClick={() => onEdit({ type: "set_units", units: draft.units - 1 })}
            className="flex size-11 items-center justify-center rounded-full text-ink-3 disabled:opacity-40"
          >
            <Icon name="minus" size={18} />
          </button>
          <output className="w-5 text-center text-base font-extrabold" aria-live="polite">
            {draft.units}
          </output>
          <button
            type="button"
            aria-label={t("add.more")}
            onClick={() => onEdit({ type: "set_units", units: draft.units + 1 })}
            className="flex size-11 items-center justify-center rounded-full text-ink-3"
          >
            <Icon name="plus" size={18} />
          </button>
        </fieldset>
      </div>

      <div>
        <div className="mb-1.5 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
          {t("add.where")}
        </div>
        <Segmented
          label={t("add.where")}
          size="lg"
          value={draft.location.id}
          onChange={(id) => {
            const location = locations.find((l) => l.id === id);
            if (location) onEdit({ type: "set_location", location });
          }}
          options={locations.map((l) => ({ value: l.id, label: l.name }))}
        />
      </div>

      <ExpiryEditor
        idPrefix="add-expiry"
        value={{ expiresOn: draft.expiresOn, dateKind: draft.dateKind }}
        predictedDays={predictedDays}
        hint={
          predictedDays === null
            ? undefined
            : t("add.usual", { name: foodName, when: durationLabel(predictedDays, t) })
        }
        onChange={(next) => onEdit({ type: "set_expiry", ...next })}
      />

      <div className="sticky bottom-0 -mx-4 mt-auto flex gap-2 bg-canvas px-4 pt-1">{actions}</div>
      <span className="sr-only" aria-live="polite">
        {draft.expiresOn ? formatDate(draft.expiresOn, language, "short") : ""}
      </span>
    </>
  );
}
