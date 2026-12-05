import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { shoppingAddCommand, shoppingTarget } from "../../../../data/commands";
import { useCommands, useFoods, useHousehold, useStock } from "../../../../data/queries";
import { FirstRun } from "../../../../ui/FirstRun";
import { FridgeCheckLink } from "../../../../ui/FridgeCheckLink";
import { Icon } from "../../../../ui/Icon";
import {
  agoLabel,
  byExpiry,
  isUnsure,
  matchesQuery,
  relativeDay,
  type StockItem,
} from "../../../../ui/model";
import {
  Avatar,
  LevelBars,
  PageTitle,
  Pill,
  SectionTitle,
  SkeletonList,
  Tile,
  useBadge,
  useLanguage,
  useName,
  useToday,
} from "../../../../ui/parts";
import { useToast } from "../../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/_tabs/inventory")({
  component: Inventory,
});

type FoodGroup = { foodId: string; lots: StockItem[] };

function byFood(items: readonly StockItem[]): FoodGroup[] {
  const groups = new Map<string, StockItem[]>();
  for (const item of [...items].sort(byExpiry)) {
    groups.set(item.foodId, [...(groups.get(item.foodId) ?? []), item]);
  }
  return [...groups].map(([foodId, lots]) => ({ foodId, lots }));
}

function Inventory() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const name = useName();
  const household = useHousehold(householdId).data;
  const stock = useStock(householdId);
  const [query, setQuery] = useState("");
  const [locationId, setLocationId] = useState<string | null>(null);

  const items = stock.data ?? [];
  const searching = query.trim() !== "";
  const matching = items.filter((item) => matchesQuery(item.names, query));
  const shown = searching
    ? matching
    : matching.filter((i) => !locationId || i.location.id === locationId);
  const sections =
    searching || !locationId
      ? (household?.locations ?? []).map((l) => ({
          key: l.id,
          title: l.name,
          items: shown.filter((i) => i.location.id === l.id),
        }))
      : [...new Set(shown.map((i) => i.category))].sort().map((category) => ({
          key: category,
          title: t(`category.${category}`),
          items: shown.filter((i) => i.category === category),
        }));

  return (
    <div className="flex flex-col gap-3 px-4 pt-[max(24px,env(safe-area-inset-top))]">
      <header className="mx-1 flex items-center justify-between">
        <PageTitle>{t("inventory.title")}</PageTitle>
        <FridgeCheckLink householdId={householdId} />
      </header>
      {stock.data?.length === 0 ? (
        <FirstRun householdId={householdId} title={t("firstRun.title")} />
      ) : (
        <>
          <label className="flex h-12 items-center gap-2.5 rounded-[14px] border border-line bg-card px-3.5 text-ink-2 focus-within:border-brand">
            <Icon name="search" />
            <span className="sr-only">{t("inventory.searchLabel")}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("inventory.searchPlaceholder")}
              className="min-w-0 flex-1 bg-transparent text-base font-semibold text-ink outline-none placeholder:text-ink-2"
            />
            {searching && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("common.clear")}
                className="-mr-2 flex size-11 items-center justify-center"
              >
                <Icon name="close" size={18} />
              </button>
            )}
          </label>
          <fieldset
            aria-label={t("inventory.filterLabel")}
            className="m-0 min-w-0 border-0 no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4"
          >
            <FilterChip on={!locationId} onClick={() => setLocationId(null)}>
              {t("inventory.all")} · {items.length}
            </FilterChip>
            {household?.locations.map((location) => (
              <FilterChip
                key={location.id}
                on={locationId === location.id}
                onClick={() => setLocationId(location.id)}
              >
                {location.name} · {items.filter((i) => i.location.id === location.id).length}
              </FilterChip>
            ))}
          </fieldset>

          <UnsureCard householdId={householdId} items={items} />
          {stock.isPending ? (
            <SkeletonList count={6} />
          ) : shown.length === 0 ? (
            <NoMatch householdId={householdId} query={query} />
          ) : (
            sections.map(
              (section) =>
                section.items.length > 0 && (
                  <section key={section.key} className="mt-0.5 flex flex-col gap-1.5">
                    <SectionTitle
                      aside={<span className="text-[13px] font-bold">{section.items.length}</span>}
                    >
                      {section.title}
                    </SectionTitle>
                    {byFood(section.items)
                      .sort((a, b) =>
                        name(a.lots[0]?.names ?? { de: "", en: "" }).localeCompare(
                          name(b.lots[0]?.names ?? { de: "", en: "" }),
                        ),
                      )
                      .map((group) => (
                        <FoodCard key={group.foodId} group={group} householdId={householdId} />
                      ))}
                  </section>
                ),
            )
          )}
        </>
      )}
    </div>
  );
}

function UnsureCard({ householdId, items }: { householdId: string; items: readonly StockItem[] }) {
  const { t } = useTranslation();
  const today = useToday();
  const count = byFood(items).filter(
    (group) => group.lots.length === 1 && group.lots[0] && isUnsure(group.lots[0], today),
  ).length;
  if (count === 0) return null;
  return (
    <Link
      to="/h/$householdId/check"
      params={{ householdId }}
      search={{ unsure: true }}
      className="pressable flex items-center gap-3 rounded-2xl bg-brand-soft px-3.5 py-3 text-ink no-underline"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card text-brand-ink">
        <Icon name="fridgeCheck" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold">
          {t("flows.unsure.title", { count })}
        </span>
        <span className="block text-[13px] font-semibold text-ink-3">{t("flows.unsure.body")}</span>
      </span>
      <span className="inline-flex min-h-10 items-center rounded-xl bg-brand px-3.5 text-sm font-extrabold text-white">
        {t("flows.unsure.start")}
      </span>
    </Link>
  );
}

function FilterChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`pressable min-h-11 shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-4 text-sm font-bold ${on ? "border-brand-ink bg-brand-ink text-canvas" : "border-line bg-card text-ink"}`}
    >
      {children}
    </button>
  );
}

function FoodCard({ group, householdId }: { group: FoodGroup; householdId: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const name = useName();
  const badge = useBadge();
  const today = useToday();
  const [expanded, setExpanded] = useState(false);
  const first = group.lots[0];
  if (!first) return null;
  const units = group.lots.reduce((sum, lot) => sum + lot.units, 0);
  const unsure = isUnsure(first, today) && group.lots.length === 1;
  const label = name(first.names);
  const link = {
    to: "/h/$householdId/food/$foodId",
    params: { householdId, foodId: group.foodId },
  } as const;

  if (unsure) {
    return (
      <Link
        to="/h/$householdId/check"
        params={{ householdId }}
        search={{ unsure: true }}
        className="pressable flex min-h-[54px] items-center gap-3 rounded-[14px] border-[1.5px] border-dashed border-bar-off px-3 py-2 text-ink no-underline"
      >
        <Tile name={label} tile="grey" size="md" />
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 break-words hyphens-auto text-base font-bold leading-snug text-ink-2">
            {label}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-ink-2">
            <span className="inline-flex items-center gap-[3px] font-extrabold text-ink-3">
              <Icon name="question" size={13} />
              {t("inventory.unsure")}
            </span>
            {t("flows.unsure.lastConfirmed", {
              when: agoLabel(first.confirmedOn, today, t, language),
            })}
          </span>
        </span>
        <span className="text-[13px] font-extrabold text-brand-ink">
          {t("inventory.stillThere")}
        </span>
      </Link>
    );
  }

  if (group.lots.length === 1) {
    return (
      <Link
        {...link}
        className="pressable flex min-h-[54px] items-center gap-3 rounded-[14px] bg-card px-3 py-2 text-ink no-underline"
      >
        <Tile name={label} tile={first.tile} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 break-words hyphens-auto text-base font-bold leading-snug">
            {label}
            {units > 1 && <span className="font-semibold text-ink-2"> ×{units}</span>}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-ink-2">
            <LevelBars level={first.level} />
            {t(`level.${first.level}`)}
          </span>
        </span>
        <Pill badge={badge(first)} />
      </Link>
    );
  }

  return (
    <div className="rounded-[14px] bg-card">
      <div className="flex items-center">
        <Link
          {...link}
          className="flex min-h-[54px] min-w-0 flex-1 items-center gap-3 rounded-[14px] py-2 pl-3 text-ink no-underline"
        >
          <Tile name={label} tile={first.tile} size="md" />
          <span className="min-w-0 flex-1">
            <span className="block line-clamp-2 break-words hyphens-auto text-base font-bold leading-snug">
              {label} <span className="font-semibold text-ink-2">×{units}</span>
            </span>
            <span className="mt-0.5 block text-xs font-semibold text-ink-2">
              {t("inventory.batches", { count: group.lots.length })}
            </span>
          </span>
        </Link>
        {!expanded && <Pill badge={badge(first)} />}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={t(expanded ? "inventory.collapse" : "inventory.expand", { name: label })}
          onClick={() => setExpanded(!expanded)}
          className="flex size-11 shrink-0 items-center justify-center text-ink-2"
        >
          <Icon name={expanded ? "chevronUp" : "chevronDown"} size={18} />
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-0.5 pr-3 pb-2.5 pl-[62px] motion-safe:animate-[fade-in_150ms_ease-out]">
          {group.lots.map((lot) => (
            <BatchRow key={lot.id} lot={lot} />
          ))}
        </div>
      )}
    </div>
  );
}

function BatchRow({ lot }: { lot: StockItem }) {
  const { t } = useTranslation();
  const badge = useBadge();
  const language = useLanguage();
  const today = useToday();
  return (
    <div className="flex min-h-[34px] items-center gap-2 border-divider border-t text-[13px] font-semibold text-ink-3">
      <LevelBars level={lot.level} />
      <span className="min-w-0 flex-1 py-1 leading-snug">
        {lot.openedOn
          ? t("stock.openedWhenCap", { when: relativeDay(lot.openedOn, today, t, language) })
          : t("stock.sealed")}
        {" · "}
        {lot.location.name}
      </span>
      {lot.addedBy && <Avatar member={lot.addedBy} />}
      <Pill badge={badge(lot)} />
    </div>
  );
}

function NoMatch({ householdId, query }: { householdId: string; query: string }) {
  const { t } = useTranslation();
  const { send } = useCommands(householdId);
  const foods = useFoods(householdId).data;
  const toast = useToast();
  const text = query.trim();
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <p className="m-0 text-base font-semibold text-ink-2">
        {text ? t("inventory.noMatch", { query: text }) : t("inventory.emptyLocation")}
      </p>
      {text && (
        <button
          type="button"
          onClick={() => {
            send(shoppingAddCommand(shoppingTarget(text, foods ?? [])));
            toast({ message: t("shopping.added", { name: text }) });
          }}
          className="pressable inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-soft px-4 font-extrabold text-brand-ink"
        >
          <Icon name="basket" size={18} />
          {t("inventory.addToList", { name: text })}
        </button>
      )}
    </div>
  );
}
