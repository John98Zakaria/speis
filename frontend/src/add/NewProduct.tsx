import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type CreateFoodCommand, createFoodCommand } from "../data/commands";
import { toPendingFood } from "../data/map";
import { useCategories, useFoods } from "../data/queries";
import { Icon } from "../ui/Icon";
import {
  addDays,
  CATEGORY_KIND,
  type Category,
  durationLabel,
  type FoodChoice,
  formatDate,
  kindDays,
  type Location,
  searchFoods,
} from "../ui/model";
import {
  Choice,
  PrimaryButton,
  SectionLabel,
  Segmented,
  useLanguage,
  useName,
  useToday,
} from "../ui/parts";
import { type DateChoice, SetDateSheet } from "../ui/SetDateSheet";
import { AddPage, EstimateBox } from "./AddPage";

export type NewProductAdd = {
  food: FoodChoice;
  create: CreateFoodCommand;
  location: Location;
  expiry: DateChoice | null;
};

/**
 * "New product": names a barcode nobody has scanned, or a food typed in search, once. The
 * category gives the estimate and the date kind; a typed date is optional.
 */
export function NewProduct({
  householdId,
  barcode,
  initialName,
  locations,
  backLabel,
  submitLabel,
  showDate = true,
  onBack,
  onPickExisting,
  onAdd,
}: {
  householdId: string;
  barcode: string | null;
  initialName: string;
  locations: readonly Location[];
  /** Where Back leads, when not to the scanner. */
  backLabel?: string;
  /** Primary button text when not adding & scanning next. */
  submitLabel?: string;
  /** Whether a lot date can be set here (false when only creating a food to link/use). */
  showDate?: boolean;
  onBack: () => void;
  onPickExisting: (food: FoodChoice) => void;
  onAdd: (add: NewProductAdd) => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const today = useToday();
  const foods = useFoods(householdId).data ?? [];
  const categories = (useCategories(householdId) ?? []).filter((c) => c.key !== "leftovers");
  const [text, setText] = useState(initialName);
  const [category, setCategory] = useState<Category | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<DateChoice | null>(null);
  const [dating, setDating] = useState(false);

  const info = categories.find((c) => c.key === category);
  const location =
    locations.find((l) => l.id === locationId) ??
    (category ? locations.find((l) => l.kind === CATEGORY_KIND[category]) : undefined) ??
    locations[0];
  const days = info && location ? (kindDays(info.shelf_life_days, location.kind) ?? null) : null;
  const dateKind = expiry?.dateKind ?? info?.date_kind ?? "best_before";
  const suggestions = text.trim().length >= 2 ? searchFoods(foods, text, language).slice(0, 4) : [];
  const ready = text.trim().length > 0 && info !== undefined && location !== undefined;

  const estimate = () => {
    if (expiry) {
      return {
        title: formatDate(expiry.expiresOn, language, "long"),
        badge: formatDate(expiry.expiresOn, language, "short"),
      };
    }
    if (days === null) return { title: t("flows.add.noEstimate"), badge: null };
    const when = `~ ${durationLabel(days, t)}`;
    return {
      title: t(dateKind === "use_by" ? "flows.manual.binIt" : "flows.manual.checkIt", { when }),
      badge: when,
    };
  };
  const box = estimate();

  const add = () => {
    if (!info || !location) return;
    const create = createFoodCommand(text, {
      category: info.key,
      location_kind: location.kind,
      date_kind: dateKind,
    });
    onAdd({
      food: toPendingFood(create, categories),
      create,
      location,
      expiry: showDate ? expiry : null,
    });
  };

  return (
    <AddPage
      title={t("flows.manual.title")}
      backLabel={backLabel ?? t("flows.manual.back")}
      onBack={onBack}
      footer={
        <div className="flex flex-col gap-1 px-4 pb-[max(20px,env(safe-area-inset-bottom))]">
          <PrimaryButton icon="plus" onClick={add} disabled={!ready}>
            {submitLabel ?? t("flows.manual.addNext")}
          </PrimaryButton>
          {showDate && (
            <button
              type="button"
              disabled={!info}
              onClick={() => setDating(true)}
              className="inline-flex min-h-11 items-center gap-1.5 self-center rounded-xl px-2 text-sm font-extrabold text-brand-ink disabled:opacity-45"
            >
              <Icon name="calendar" size={16} />
              {t("flows.manual.setRealDateInstead")}
            </button>
          )}
        </div>
      }
    >
      {barcode && (
        <div className="flex items-center gap-2.5 rounded-[14px] bg-track px-3 py-2.5 text-[13px] font-semibold text-ink-3">
          <Icon name="scan" size={20} />
          <span>{t("flows.manual.barcodeNew", { code: barcode })}</span>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <SectionLabel htmlFor="new-product-name">{t("flows.manual.name")}</SectionLabel>
        <input
          id="new-product-name"
          type="text"
          value={text}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
          className="h-[52px] w-full rounded-[14px] border-[1.5px] border-line bg-card px-3.5 text-[17px] font-bold text-ink outline-none focus:border-brand"
        />
        {suggestions.length > 0 && (
          <fieldset
            aria-label={t("flows.manual.isItOneOf")}
            className="m-0 mt-1 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
          >
            <span className="mx-1 text-[13px] font-semibold text-ink-2">
              {t("flows.manual.isItOneOf")}
            </span>
            {suggestions.map((food) => (
              <button
                key={food.id}
                type="button"
                onClick={() => onPickExisting(food)}
                className="pressable inline-flex min-h-9 items-center rounded-full border-[1.5px] border-line border-dashed bg-card px-3 text-sm font-bold text-ink"
              >
                {name(food.names)}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <fieldset
        aria-label={t("flows.manual.category")}
        className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
      >
        <SectionLabel>{t("flows.manual.category")}</SectionLabel>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <Choice
              key={c.key}
              on={category === c.key}
              onClick={() => {
                setCategory(c.key);
                setLocationId(null);
              }}
            >
              {t(`category.${c.key}`)}
            </Choice>
          ))}
        </div>
      </fieldset>
      {info && (
        <EstimateBox
          title={box.title}
          body={
            expiry
              ? t("flows.add.exactLine", {
                  kind: t(
                    dateKind === "use_by" ? "expiry.useBy" : "expiry.bestBefore",
                  ).toLowerCase(),
                })
              : `${t("flows.manual.estimateBody")} ${t(dateKind === "use_by" ? "flows.manual.useByBody" : "flows.manual.bestBeforeBody")}`
          }
          badge={box.badge}
        />
      )}
      <div className="flex flex-col gap-1.5">
        <SectionLabel>{t("add.where")}</SectionLabel>
        <Segmented
          label={t("add.where")}
          size="lg"
          value={location?.id ?? ""}
          onChange={setLocationId}
          options={locations.map((l) => ({ value: l.id, label: l.name }))}
        />
      </div>
      {dating && (
        <SetDateSheet
          name={text.trim() || t("flows.manual.title")}
          current={{
            expiresOn: expiry?.expiresOn ?? (days === null ? null : addDays(today, days)),
            dateKind,
          }}
          estimated={expiry === null}
          onSave={(choice) => {
            setExpiry(choice);
            setDating(false);
          }}
          onClose={() => setDating(false)}
        />
      )}
    </AddPage>
  );
}
