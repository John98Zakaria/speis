import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type CreateFoodCommand, createFoodCommand } from "../data/commands";
import { toPendingFood } from "../data/map";
import { useCategories, useFoods } from "../data/queries";
import { Icon } from "../ui/Icon";
import {
  addDays,
  durationLabel,
  type FoodChoice,
  type IsoDate,
  kindDays,
  type Location,
  predictedShelfLife,
} from "../ui/model";
import { Segmented, Tile, useToday } from "../ui/parts";
import { AddPage, Choice, EstimateBox, PrimaryButton, SectionLabel } from "./AddPage";

export type HomemadeAdd = {
  food: FoodChoice;
  create: CreateFoodCommand | null;
  units: number;
  location: Location;
  expiresOn: IsoDate | null;
};

const COOKED_AGO = [0, 1, 2] as const;

/**
 * "Something you cooked": a homemade dish counted in portions. It is a custom food in the
 * leftovers category, so it is use by and carries the pot mark.
 */
export function Homemade({
  householdId,
  locations,
  onBack,
  onAdd,
}: {
  householdId: string;
  locations: readonly Location[];
  onBack: () => void;
  onAdd: (add: HomemadeAdd) => void;
}) {
  const { t } = useTranslation();
  const today = useToday();
  const foods = useFoods(householdId).data ?? [];
  const categories = useCategories(householdId) ?? [];
  const dishes = foods.filter((f) => f.homemade).slice(0, 6);
  const places = locations.filter((l) => l.kind === "fridge" || l.kind === "freezer");
  const [text, setText] = useState("");
  const [portions, setPortions] = useState(2);
  const [ago, setAgo] = useState<(typeof COOKED_AGO)[number]>(0);
  const [changingDay, setChangingDay] = useState(false);
  const [locationId, setLocationId] = useState(places[0]?.id ?? locations[0]?.id ?? "");
  const location = locations.find((l) => l.id === locationId) ?? locations[0];

  const typed = text.trim();
  const existing = dishes.find((f) =>
    Object.values(f.names).some((n) => n.toLowerCase() === typed.toLowerCase()),
  );
  const draft = (): { food: FoodChoice; create: CreateFoodCommand | null } | null => {
    if (!typed || !location) return null;
    if (existing) return { food: existing, create: null };
    const create = createFoodCommand(typed, {
      category: "leftovers",
      location_kind: location.kind,
      date_kind: "use_by",
    });
    return { food: toPendingFood(create, categories), create };
  };
  const preview = draft();
  const leftovers = categories.find((c) => c.key === "leftovers");
  const days =
    preview && location
      ? predictedShelfLife(preview.food, location)
      : location
        ? (kindDays(leftovers?.shelf_life_days, location.kind) ?? null)
        : null;
  const cookedOn = addDays(today, -ago);
  const left = days === null ? null : Math.max(0, days - ago);
  const frozen = location?.kind === "freezer";
  const when = left === null ? null : `~ ${durationLabel(left, t)}`;
  const dayLabel = [
    t("flows.homemade.today"),
    t("flows.homemade.yesterday"),
    t("flows.homemade.twoDays"),
  ];

  const add = () => {
    if (!preview || !location) return;
    onAdd({
      ...preview,
      units: portions,
      location,
      expiresOn: days === null ? null : addDays(cookedOn, days),
    });
  };

  return (
    <AddPage
      title={t("flows.homemade.title")}
      backLabel={t("flows.homemade.back")}
      onBack={onBack}
      footer={
        <div className="px-4 pb-[max(20px,env(safe-area-inset-bottom))]">
          <PrimaryButton icon="plus" onClick={add} disabled={!preview}>
            {t("flows.homemade.add")}
          </PrimaryButton>
        </div>
      }
    >
      <div className="flex items-center gap-3.5">
        <Tile name={typed || "Ho"} tile="peach" size="xl" homemade />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-ink-2">
            {t("flows.homemade.markLine")}
          </span>
          <span className="block truncate text-xl font-extrabold">
            {typed || t("flows.homemade.placeholder")}
          </span>
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <SectionLabel htmlFor="homemade-name">{t("flows.homemade.what")}</SectionLabel>
        <input
          id="homemade-name"
          type="text"
          value={text}
          autoComplete="off"
          placeholder={t("flows.homemade.placeholder")}
          onChange={(event) => setText(event.target.value)}
          className="h-[52px] w-full rounded-[14px] border-[1.5px] border-line bg-card px-3.5 text-[17px] font-bold text-ink outline-none placeholder:text-ink-2 placeholder:font-semibold focus:border-brand"
        />
        {dishes.length > 0 && (
          <fieldset
            aria-label={t("flows.homemade.recent")}
            className="m-0 mt-0.5 flex min-w-0 flex-wrap gap-1.5 border-0 p-0"
          >
            {dishes.map((dish) => {
              const dishName = Object.values(dish.names)[0] ?? "";
              return (
                <Choice
                  key={dish.id}
                  on={existing?.id === dish.id}
                  onClick={() => setText(dishName)}
                >
                  {dishName}
                </Choice>
              );
            })}
          </fieldset>
        )}
      </div>
      <div className="overflow-hidden rounded-2xl bg-card">
        <div className="flex min-h-16 items-center gap-3 px-3.5">
          <span className="flex-1">
            <span className="block text-base font-extrabold">{t("flows.homemade.portions")}</span>
            <span className="block text-[13px] font-semibold text-ink-2">
              {t("flows.homemade.portionsHint")}
            </span>
          </span>
          <button
            type="button"
            aria-label={t("flows.homemade.fewer")}
            disabled={portions <= 1}
            onClick={() => setPortions((n) => Math.max(1, n - 1))}
            className="pressable flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-card text-brand-ink disabled:opacity-40"
          >
            <Icon name="minus" size={18} />
          </button>
          <output aria-live="polite" className="w-8 text-center text-[22px] font-extrabold">
            {portions}
          </output>
          <button
            type="button"
            aria-label={t("flows.homemade.more")}
            onClick={() => setPortions((n) => n + 1)}
            className="pressable flex size-11 items-center justify-center rounded-full border-[1.5px] border-line bg-card text-brand-ink"
          >
            <Icon name="plus" size={18} />
          </button>
        </div>
        <div className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5">
          <span className="flex-1 text-base font-extrabold">
            {t("flows.homemade.cooked")} · {dayLabel[ago]}
          </span>
          {changingDay ? (
            <span className="flex gap-1">
              {COOKED_AGO.map((n) => (
                <Choice
                  key={n}
                  on={ago === n}
                  onClick={() => {
                    setAgo(n);
                    setChangingDay(false);
                  }}
                >
                  {dayLabel[n]}
                </Choice>
              ))}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setChangingDay(true)}
              className="min-h-11 rounded-xl px-1 text-sm font-extrabold text-brand-ink"
            >
              {t("flows.homemade.change")}
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <SectionLabel>{t("add.where")}</SectionLabel>
        <Segmented
          label={t("add.where")}
          size="lg"
          value={location?.id ?? ""}
          onChange={setLocationId}
          options={places.map((l) => ({
            value: l.id,
            label:
              l.kind === "freezer" ? (
                <>
                  <Icon name="snow" size={16} />
                  {l.name}
                </>
              ) : (
                l.name
              ),
          }))}
        />
      </div>
      <EstimateBox
        title={
          when === null
            ? t("flows.add.noEstimate")
            : frozen
              ? when
              : t("flows.manual.binIt", { when })
        }
        body={t(frozen ? "flows.homemade.freezerBody" : "flows.homemade.fridgeBody")}
        badge={when}
        urgent={!frozen}
      />
    </AddPage>
  );
}
