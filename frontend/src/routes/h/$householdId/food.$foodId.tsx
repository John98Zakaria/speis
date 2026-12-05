import { createFileRoute, Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  freezeCommand,
  moveCommand,
  renameFoodCommand,
  setExpiryCommand,
  setLevelCommand,
  setStapleCommand,
  shoppingAddCommand,
} from "../../../data/commands";
import {
  useCommands,
  useFoods,
  useHistory,
  useHousehold,
  useShopping,
  useStock,
} from "../../../data/queries";
import { Icon, type IconName } from "../../../ui/Icon";
import {
  byExpiry,
  type FoodChoice,
  formatDayMonth,
  type HistoryKind,
  type Level,
  type Location,
  type Names,
  relativeDay,
  type StockItem,
  type TileHue,
} from "../../../ui/model";
import { NameForm } from "../../../ui/NameForm";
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
import { SetDateSheet } from "../../../ui/SetDateSheet";
import { type StockAction, useStockAction } from "../../../ui/StockCard";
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
          <FoodHeader
            householdId={householdId}
            food={food}
            names={names}
            tile={food?.tile ?? first?.tile ?? "grey"}
            subtitle={`${t(`category.${food?.category ?? first?.category ?? "pantry"}`)} · ${
              units > 0 ? t("detail.inStock", { count: units }) : t("detail.noneLeft")
            }`}
          />
          {food && <StapleSwitch householdId={householdId} food={food} />}
          <OnTheList householdId={householdId} foodId={foodId} name={name(names)} />

          {lots.length > 0 && <SectionTitle>{t("detail.batches")}</SectionTitle>}
          {lots.map((lot) => (
            <Batch key={lot.id} lot={lot} householdId={householdId} />
          ))}
          <History householdId={householdId} foodId={foodId} />
        </>
      )}
    </div>
  );
}

function FoodHeader({
  householdId,
  food,
  names,
  tile,
  subtitle,
}: {
  householdId: string;
  food: FoodChoice | undefined;
  names: Names;
  tile: TileHue;
  subtitle: string;
}) {
  const { t } = useTranslation();
  const name = useName();
  const { send } = useCommands(householdId);
  const [renaming, setRenaming] = useState(false);
  if (renaming && food) {
    return (
      <NameForm
        label={t("detail.nameLabel")}
        initial={name(names)}
        submitLabel={t("common.save")}
        onCancel={() => setRenaming(false)}
        onSubmit={async (next) => {
          send(renameFoodCommand(food.id, next));
          setRenaming(false);
        }}
      />
    );
  }
  return (
    <header className="flex items-center gap-3.5">
      <Tile name={name(names)} tile={tile} size="hero" />
      <div className="min-w-0 flex-1">
        <h1 className="m-0 break-words text-[26px] font-extrabold leading-[1.15] hyphens-auto">
          {name(names)}
        </h1>
        <div className="text-sm font-semibold text-ink-2">{subtitle}</div>
      </div>
      {food?.custom && (
        <button
          type="button"
          onClick={() => setRenaming(true)}
          aria-label={t("detail.rename")}
          className="pressable flex size-11 shrink-0 items-center justify-center rounded-full bg-track text-ink-3"
        >
          <Icon name="pencil" size={20} />
        </button>
      )}
    </header>
  );
}

function StapleSwitch({ householdId, food }: { householdId: string; food: FoodChoice }) {
  const { t } = useTranslation();
  const { send } = useCommands(householdId);
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-card px-3.5 py-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[#4f9a73]">
      <span className="min-w-0 flex-1">
        <span className="block text-base font-extrabold">{t("detail.staple")}</span>
        <span className="block text-[13px] font-semibold text-ink-2">
          {food.staple ? t("detail.stapleOn") : t("detail.stapleOff")}
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={food.staple}
        checked={food.staple}
        onChange={(event) => send(setStapleCommand(food.id, event.target.checked))}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors duration-150 ${food.staple ? "bg-brand" : "bg-bar-off"}`}
      >
        <span
          className={`absolute top-[3px] size-[26px] rounded-full bg-white shadow-sm transition-[left] duration-150 ${food.staple ? "left-[23px]" : "left-[3px]"}`}
        />
      </span>
    </label>
  );
}

/** One tap to put this food on the list, or where to find it when it already is. */
function OnTheList({
  householdId,
  foodId,
  name,
}: {
  householdId: string;
  foodId: string;
  name: string;
}) {
  const { t } = useTranslation();
  const shopping = useShopping(householdId).data;
  const undoable = useUndoable(householdId);
  if (!shopping) return null;
  const listed = shopping.find((item) => item.foodId === foodId && !item.checked);
  const row =
    "pressable flex min-h-14 items-center gap-3 rounded-2xl bg-card px-3.5 text-left text-base font-extrabold";
  if (listed) {
    return (
      <Link
        to="/h/$householdId/shopping"
        params={{ householdId }}
        className={`${row} text-ink no-underline`}
      >
        <Icon name="basket" className="text-brand-ink" />
        <span className="min-w-0 flex-1">
          {t("detail.onList")}
          {listed.units > 1 && ` ×${listed.units}`}
        </span>
        <Icon name="chevronRight" className="text-ink-2" />
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() =>
        undoable(shoppingAddCommand({ food_id: foodId }), t("detail.putOnList", { name }))
      }
      className={`${row} text-brand-ink`}
    >
      <Icon name="basket" />
      <span className="min-w-0 flex-1">{t("detail.addToList")}</span>
      <Icon name="plus" size={20} />
    </button>
  );
}

const LEVELS: Level[] = ["low", "half", "full"];

function Batch({ lot, householdId }: { lot: StockItem; householdId: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const today = useToday();
  const name = useName();
  const household = useHousehold(householdId).data;
  const { send } = useCommands(householdId);
  const undoable = useUndoable(householdId);
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const others = (household?.locations ?? []).filter((l) => l.id !== lot.location.id);

  const moveTo = (to: Location) => {
    setMoving(false);
    const command =
      to.kind === "freezer" && lot.location.kind !== "freezer"
        ? freezeCommand(lot, to, today)
        : moveCommand(lot, to);
    undoable(command, t("actions.done.move", { name: name(lot.names), place: to.name }));
  };

  const stockAction = useStockAction(householdId);
  const act = (action: StockAction) => stockAction(lot, action);

  return (
    <article className="flex flex-col gap-3 rounded-[18px] bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 min-w-0 text-base font-extrabold">
          <button
            type="button"
            onClick={() => setMoving(!moving)}
            aria-expanded={moving}
            disabled={others.length === 0}
            aria-label={t("detail.moveLabel", { place: lot.location.name })}
            className="pressable -my-2 -ml-1 inline-flex min-h-11 items-center gap-1 rounded-xl px-1 text-left"
          >
            <span className="break-words">{lot.location.name}</span>
            {lot.units > 1 && <span className="font-semibold text-ink-2">×{lot.units}</span>}
            {others.length > 0 && <Icon name="chevronDown" size={16} className="text-ink-2" />}
          </button>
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

      {moving && (
        <fieldset
          aria-label={t("detail.moveTo")}
          className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 motion-safe:animate-[fade-in_150ms_ease-out]"
        >
          <legend className="mb-1.5 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
            {t("detail.moveTo")}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {others.map((location) => (
              <button
                key={location.id}
                type="button"
                onClick={() => moveTo(location)}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-xl border-[1.5px] border-line bg-card px-3.5 text-sm font-bold"
              >
                {location.kind === "freezer" && (
                  <Icon name="snow" size={16} className="text-freeze-ink" />
                )}
                {location.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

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
              onClick={() => send(setLevelCommand(lot, level))}
              className={`pressable flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[11px] text-sm font-bold ${on ? "bg-thumb text-brand-ink shadow-[0_1px_3px_rgba(30,38,33,.14)]" : "text-ink-3"}`}
            >
              <LevelBars level={level} />
              {t(`levelShort.${level}`)}
            </button>
          );
        })}
      </fieldset>

      {editing && (
        <SetDateSheet
          name={`${name(lot.names)} · ${lot.location.name}`}
          current={lot}
          estimated={lot.estimated}
          onClose={() => setEditing(false)}
          onSave={(choice) => {
            setEditing(false);
            undoable(
              setExpiryCommand(lot, choice.expiresOn, choice.dateKind),
              t("flows.setDate.saved", { name: name(lot.names) }),
            );
          }}
        />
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
        {lot.estimated && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="-my-1 flex min-h-8 items-center gap-2 self-start rounded-lg text-left font-extrabold text-brand-ink"
          >
            <Icon name="calendar" size={15} />
            {t("flows.setDate.setRealDate")}
          </button>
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
  gone: "close",
  frozen: "snow",
  expiry_set: "calendar",
  confirmed: "fridgeCheck",
  moved: "box",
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
