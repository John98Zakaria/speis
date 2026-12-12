import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useFoods } from "../data/queries";
import { Icon } from "../ui/Icon";
import {
  type Category,
  defaultLocation,
  durationLabel,
  type FoodChoice,
  type Location,
  predictedShelfLife,
  searchFoods,
} from "../ui/model";
import { SectionLabel, Tile, useLanguage, useName } from "../ui/parts";
import { AddPage } from "./AddPage";

const LOOSE: ReadonlySet<Category> = new Set([
  "vegetables",
  "fresh_herbs",
  "mushrooms",
  "fruit",
  "bread",
  "cake",
]);

export type QuickPick = { food: FoodChoice; units: number };

/** "Quick add": loose items without a barcode, one tap per item, all with estimated dates. */
export function QuickAdd({
  householdId,
  locations,
  onBack,
  onAdd,
  onCreate,
}: {
  householdId: string;
  locations: readonly Location[];
  onBack: () => void;
  onAdd: (picks: QuickPick[]) => void;
  onCreate?: (name: string) => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const foods = useFoods(householdId).data ?? [];
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  const loose = foods.filter((f) => LOOSE.has(f.category));
  const often = [...loose, ...foods.filter((f) => !LOOSE.has(f.category) && !f.homemade)].slice(
    0,
    12,
  );
  const text = query.trim();
  const shown = text ? searchFoods(foods, text, language).slice(0, 12) : often;
  const exact =
    text !== "" &&
    shown.some((food) =>
      Object.values(food.names).some((n) => n.toLowerCase() === text.toLowerCase()),
    );
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const bump = (food: FoodChoice, by: number) =>
    setCounts((current) => {
      const next = new Map(current);
      const n = Math.max(0, (next.get(food.id) ?? 0) + by);
      if (n === 0) next.delete(food.id);
      else next.set(food.id, n);
      return next;
    });
  const add = () =>
    onAdd(
      [...counts].flatMap(([id, units]) => {
        const food = foods.find((f) => f.id === id);
        return food ? [{ food, units }] : [];
      }),
    );

  return (
    <AddPage
      title={t("flows.quick.title")}
      subtitle={t("flows.quick.subtitle")}
      backLabel={t("flows.manual.back")}
      onBack={onBack}
      footer={
        <div className="flex items-center gap-3 border-line border-t bg-card px-4 pt-3 pb-[max(20px,env(safe-area-inset-bottom))]">
          <span className="min-w-0 flex-1" aria-live="polite">
            <span className="block text-base font-extrabold">
              {total === 0 ? t("flows.quick.nothing") : t("flows.quick.picked", { count: total })}
            </span>
            <span className="block text-xs font-semibold text-ink-2">
              {t("flows.quick.estimated")}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setCounts(new Map())}
            disabled={total === 0}
            className="pressable min-h-[52px] rounded-2xl border-[1.5px] border-line bg-card px-3.5 text-sm font-extrabold text-ink-3 disabled:opacity-50"
          >
            {t("common.clear")}
          </button>
          <button
            type="button"
            onClick={add}
            disabled={total === 0}
            className="pressable min-h-[52px] rounded-2xl bg-brand px-5 text-[17px] font-extrabold text-white disabled:opacity-50"
          >
            {t("flows.quick.addToStock")}
          </button>
        </div>
      }
    >
      <label className="flex h-12 items-center gap-2.5 rounded-[14px] border border-line bg-card px-3.5 text-ink-2 focus-within:border-brand">
        <Icon name="search" />
        <span className="sr-only">{t("flows.quick.search")}</span>
        <input
          type="search"
          value={query}
          placeholder={t("flows.quick.searchPlaceholder")}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 border-0 bg-transparent text-base font-semibold text-ink outline-none"
        />
      </label>
      <SectionLabel>{text ? t("flows.quick.results") : t("flows.quick.often")}</SectionLabel>
      {text && !exact && onCreate && (
        <button
          type="button"
          onClick={() => onCreate(text)}
          className="pressable flex min-h-14 w-full items-center gap-3 rounded-2xl bg-card px-3.5 text-left text-base font-extrabold text-brand-ink"
        >
          <span className="flex size-[38px] items-center justify-center rounded-[11px] bg-brand-soft">
            <Icon name="plus" />
          </span>
          {t("add.createFood", { name: text })}
        </button>
      )}
      {shown.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {shown.map((food) => {
            const n = counts.get(food.id) ?? 0;
            const days = predictedShelfLife(food, defaultLocation(food, locations));
            const foodName = name(food.names);
            return (
              <div key={food.id} className="relative">
                <button
                  type="button"
                  onClick={() => bump(food, 1)}
                  className={`pressable flex min-h-[104px] w-full flex-col items-center gap-1 rounded-2xl border-2 bg-card px-1 pt-2.5 pb-2 ${n > 0 ? "border-brand" : "border-transparent"}`}
                >
                  <Tile
                    short={food.short}
                    icon={food.icon}
                    tile={food.tile}
                    homemade={food.homemade}
                  />
                  <span className="w-full line-clamp-2 break-words hyphens-auto text-center text-sm font-extrabold leading-tight">
                    {foodName}
                  </span>
                  {days !== null && (
                    <span className="text-xs font-semibold text-ink-2">
                      ~ {durationLabel(days, t)}
                    </span>
                  )}
                </button>
                {n > 0 && (
                  <button
                    type="button"
                    aria-label={t("flows.quick.less", { name: foodName })}
                    onClick={() => bump(food, -1)}
                    className="absolute -top-1.5 -right-1 flex h-[26px] min-w-[26px] items-center justify-center rounded-full border-2 border-canvas bg-brand px-1.5 text-sm font-extrabold text-white"
                  >
                    ×{n}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="m-0 py-6 text-center text-sm font-semibold text-ink-2">
          {t("flows.quick.noMatches")}
        </p>
      )}
    </AddPage>
  );
}
