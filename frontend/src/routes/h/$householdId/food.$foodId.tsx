import { createFileRoute, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  newId,
  useFoods,
  useHistory,
  useHousehold,
  useStock,
  useStockCommand,
} from "../../../data/queries";
import { ExpiryEditor } from "../../../ui/ExpiryEditor";
import { Icon, type IconName } from "../../../ui/Icon";
import {
  byExpiry,
  formatDayMonth,
  type HistoryKind,
  type Level,
  relativeDay,
  type StockItem,
} from "../../../ui/model";
import {
  Avatar,
  ExpiryStack,
  LevelBars,
  SectionTitle,
  SkeletonList,
  Tile,
  useLanguage,
  useName,
  useToday,
} from "../../../ui/parts";
import { commandFor, type StockAction } from "../../../ui/StockCard";
import { useUndoable } from "../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/food/$foodId")({
  component: FoodDetail,
});

function FoodDetail() {
  const { t } = useTranslation();
  const { householdId, foodId } = Route.useParams();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const name = useName();
  const foods = useFoods(householdId);
  const stock = useStock(householdId);
  const food = foods.data?.find((f) => f.id === foodId);
  const lots = (stock.data ?? []).filter((item) => item.foodId === foodId).sort(byExpiry);
  const first = lots[0];
  const names = food?.names ?? first?.names;
  const units = lots.reduce((sum, lot) => sum + lot.units, 0);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-canvas px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[calc(32px+env(safe-area-inset-bottom))]">
      <div>
        <button
          type="button"
          onClick={() =>
            canGoBack
              ? router.history.back()
              : void router.navigate({ to: "/h/$householdId/inventory", params: { householdId } })
          }
          className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-xl pr-2 text-[15px] font-extrabold text-brand-ink"
        >
          <Icon name="back" size={22} />
          {t("common.back")}
        </button>
      </div>

      {!names ? (
        <SkeletonList count={3} />
      ) : (
        <>
          <header className="flex items-center gap-3.5">
            <Tile name={name(names)} tile={food?.tile ?? first?.tile ?? "grey"} size="hero" />
            <div>
              <h1 className="m-0 text-[26px] font-extrabold leading-[1.15]">{name(names)}</h1>
              <div className="text-sm font-semibold text-ink-2">
                {t(`category.${food?.category ?? first?.category ?? "other"}`)} ·{" "}
                {units > 0 ? t("detail.inStock", { count: units }) : t("detail.noneLeft")}
              </div>
            </div>
          </header>

          {lots.length > 0 && (
            <SectionTitle>{t("detail.batches", { count: lots.length })}</SectionTitle>
          )}
          {lots.map((lot) => (
            <Batch
              key={lot.id}
              lot={lot}
              householdId={householdId}
              predictedDays={food?.shelfLifeDays[lot.location.kind] ?? null}
            />
          ))}
          <History householdId={householdId} foodId={foodId} />
        </>
      )}
    </div>
  );
}

const LEVELS: Level[] = ["low", "half", "full"];

function Batch({
  lot,
  householdId,
  predictedDays,
}: {
  lot: StockItem;
  householdId: string;
  predictedDays: number | null;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const name = useName();
  const household = useHousehold(householdId).data;
  const command = useStockCommand(householdId);
  const undoable = useUndoable(householdId);
  const [editing, setEditing] = useState(false);

  const act = (action: StockAction) => {
    const next = commandFor(
      action,
      lot,
      household?.locations.find((l) => l.kind === "freezer"),
      today,
    );
    if (next) undoable(next, t(`actions.done.${action}`, { name: name(lot.names) }));
  };

  return (
    <article className="flex flex-col gap-3 rounded-[18px] bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-base font-extrabold">
          {lot.location.name}
          {lot.units > 1 && <span className="font-semibold text-ink-2"> ×{lot.units}</span>}
        </h2>
        <button
          type="button"
          onClick={() => setEditing(!editing)}
          aria-expanded={editing}
          aria-label={t("detail.changeDate")}
          className="pressable -my-2 flex min-h-11 items-center gap-1 rounded-xl"
        >
          <ExpiryStack item={lot} />
          <Icon name="pencil" size={16} className="text-ink-2" />
        </button>
      </div>

      <fieldset
        aria-label={t("detail.levelLabel")}
        className="m-0 min-w-0 border-0 flex gap-1 rounded-[14px] bg-track p-1"
      >
        {LEVELS.map((level) => {
          const on = lot.level === level;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={on}
              onClick={() => command.mutate({ type: "set_level", id: newId(), item: lot, level })}
              className={`pressable flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[11px] text-sm font-bold ${on ? "bg-thumb text-brand-ink shadow-[0_1px_3px_rgba(30,38,33,.14)]" : "text-ink-3"}`}
            >
              <LevelBars level={level} />
              {t(`levelShort.${level}`)}
            </button>
          );
        })}
      </fieldset>

      {editing && (
        <div className="motion-safe:animate-[fade-in_150ms_ease-out]">
          <ExpiryEditor
            idPrefix={`expiry-${lot.id}`}
            value={{ expiresOn: lot.expiresOn, dateKind: lot.dateKind }}
            predictedDays={predictedDays}
            onChange={(next) =>
              command.mutate({ type: "set_expiry", id: newId(), item: lot, ...next })
            }
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-3">
        {lot.openedOn ? (
          <span className="flex items-center gap-2">
            <Icon name="opened" size={15} />
            {t("stock.openedWhenCap", { when: relativeDay(lot.openedOn, today, t, language) })}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Icon name="sealed" size={15} />
            {t("stock.sealed")}
          </span>
        )}
        {lot.confirmedOn !== lot.addedOn && (
          <span className="flex items-center gap-2">
            <Icon name="check" size={15} />
            {t("detail.confirmed", { when: relativeDay(lot.confirmedOn, today, t, language) })}
          </span>
        )}
        <span className="flex items-center gap-2">
          <Icon name="plus" size={15} />
          {t("detail.added", { when: formatDayMonth(lot.addedOn, language) })}
          {lot.addedBy && <Avatar member={lot.addedBy} />}
        </span>
      </div>

      <div className="flex gap-1.5">
        <ActionButton
          icon="check"
          label={t("actions.eaten")}
          primary
          onClick={() => act("eaten")}
        />
        <ActionButton icon="bin" label={t("actions.discarded")} onClick={() => act("discarded")} />
        <ActionButton
          icon="snow"
          label={t("actions.freeze")}
          className="text-freeze-ink"
          disabled={lot.location.kind === "freezer"}
          onClick={() => act("freeze")}
        />
        <ActionButton
          icon="opened"
          label={lot.openedOn ? t("actions.isOpen") : t("actions.open")}
          disabled={lot.openedOn !== null}
          onClick={() => act("open")}
        />
      </div>
    </article>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  primary = false,
  disabled = false,
  className = "",
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`pressable flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-[13px] border-[1.5px] text-xs font-bold disabled:border-transparent disabled:bg-track disabled:text-ink-2 ${primary ? "border-brand bg-brand text-white" : `border-line bg-card text-ink ${className}`}`}
    >
      <Icon name={icon} size={20} />
      {label}
    </button>
  );
}

const HISTORY_ICON: Record<HistoryKind, IconName> = {
  added: "plus",
  opened: "opened",
  level_set: "down",
  used_up: "check",
  discarded: "bin",
  frozen: "snow",
  expiry_set: "calendar",
  confirmed: "fridgeCheck",
};

function History({ householdId, foodId }: { householdId: string; foodId: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const history = useHistory(householdId, foodId);
  if (!history.data || history.data.length === 0) return null;
  return (
    <section className="mt-1 flex flex-col gap-1.5">
      <SectionTitle>{t("detail.history")}</SectionTitle>
      <ol className="m-0 list-none overflow-hidden rounded-2xl bg-card p-0">
        {history.data.slice(0, 12).map((entry) => (
          <li
            key={entry.id}
            className="flex min-h-12 items-center gap-3 border-divider border-t px-3.5 text-sm font-semibold first:border-t-0"
          >
            <span className="flex size-8 items-center justify-center rounded-[10px] bg-chip text-chip-ink">
              <Icon name={HISTORY_ICON[entry.kind]} size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">
                {t(`history.${entry.kind}`)}
                {entry.level && ` · ${t(`levelShort.${entry.level}`)}`}
              </span>
              <span className="block text-xs text-ink-2">{entry.location}</span>
            </span>
            <span className="text-xs text-ink-2">{relativeDay(entry.on, today, t, language)}</span>
            {entry.by && <Avatar member={entry.by} />}
          </li>
        ))}
      </ol>
    </section>
  );
}
