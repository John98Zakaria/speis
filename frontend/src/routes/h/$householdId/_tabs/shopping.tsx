import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sheet } from "../../../../add/FoodSearch";
import {
  shoppingCheckCommand,
  shoppingClaimCommand,
  shoppingQuantityCommand,
  shoppingRemoveCommand,
} from "../../../../data/commands";
import { useCommands, useHousehold, useShopping, useTrips } from "../../../../data/queries";
import { asksAboutTrip, declineTrip, tripDeclinedAt } from "../../../../data/trip";
import { FridgeCheckLink } from "../../../../ui/FridgeCheckLink";
import { Icon } from "../../../../ui/Icon";
import type { ShoppingItem, ShoppingTrip } from "../../../../ui/model";
import { useOnline } from "../../../../ui/OfflineBanner";
import {
  Avatar,
  AvatarStack,
  Checkbox,
  PageTitle,
  PrimaryButton,
  SectionTitle,
  SkeletonList,
  useLanguage,
} from "../../../../ui/parts";
import { ShoppingAdd } from "../../../../ui/ShoppingAdd";
import { useToast, useUndoable } from "../../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/_tabs/shopping")({
  component: Shopping,
});

function Shopping() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const shopping = useShopping(householdId);
  const items = shopping.data ?? [];
  const open = items.filter((item) => !item.checked);
  const auto = open.filter((item) => item.source === "auto");
  const manual = open.filter((item) => item.source === "manual");
  const basket = items.filter((item) => item.checked);
  const trip = useTrips(householdId, { live: true });
  const together = (useHousehold(householdId).data?.members.length ?? 0) > 1;
  const online = useOnline();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const tripRunning = trip.trips.length > 0;
  const start = () => trip.start().catch(() => toast({ message: t("shopping.trip.failed") }));
  const onBasket = () => {
    const declinedAt = tripDeclinedAt(householdId);
    const hasTrip = trip.mine !== undefined;
    if (together && asksAboutTrip({ hasTrip, online, declinedAt, now: Date.now() })) {
      setAsking(true);
    }
  };
  const row = (item: ShoppingItem) => (
    <Row
      key={item.id}
      item={item}
      householdId={householdId}
      claims={tripRunning}
      onBasket={onBasket}
    />
  );

  return (
    <div className="flex flex-col gap-3 px-4 pt-[max(24px,env(safe-area-inset-top))]">
      <header className="mx-1 flex items-center justify-between">
        <div>
          <PageTitle>{t("shopping.title")}</PageTitle>
          {open.length > 0 && (
            <span className="text-[13px] font-bold text-ink-2">
              {t("shopping.openCount", { count: open.length })}
            </span>
          )}
        </div>
        <FridgeCheckLink householdId={householdId} />
      </header>
      {together && (
        <TripBar trips={trip.trips} online={online} onStart={trip.start} onEnd={trip.end} />
      )}
      <ShoppingAdd householdId={householdId} items={items} />

      {shopping.isPending ? (
        <SkeletonList count={5} />
      ) : items.length === 0 ? (
        <p className="m-0 px-6 py-10 text-center text-base font-semibold text-ink-2">
          {t("shopping.empty")}
        </p>
      ) : (
        <>
          {auto.length > 0 && (
            <Group title={t("shopping.ranOut")} icon>
              {auto.map(row)}
            </Group>
          )}
          {manual.length > 0 && <Group title={t("shopping.addedByHand")}>{manual.map(row)}</Group>}
          {basket.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <SectionTitle>{t("shopping.basket", { count: basket.length })}</SectionTitle>
              <div className="overflow-hidden rounded-2xl bg-basket">
                {basket.map(row)}
                <div className="flex items-center gap-2.5 border-bar-off/40 border-t py-2.5 pr-2.5 pl-3.5">
                  <span className="flex-1 text-[13px] font-bold text-brand-ink">
                    {t("shopping.unpackHint")}
                  </span>
                  <Link
                    to="/h/$householdId/add"
                    params={{ householdId }}
                    className="pressable inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand px-4 text-[15px] font-extrabold text-white no-underline"
                  >
                    <Icon name="scan" size={18} />
                    {t("shopping.unpackNow")}
                  </Link>
                </div>
              </div>
            </section>
          )}
        </>
      )}
      {asking && (
        <TripQuestion
          onYes={() => {
            setAsking(false);
            void start();
          }}
          onNo={() => {
            declineTrip(householdId);
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}

/** "Anna ist einkaufen, seit 17:40" for everyone, with Fertig for the shopper. Without a trip
 * of your own, starting one. */
function TripBar({
  trips,
  online,
  onStart,
  onEnd,
}: {
  trips: readonly ShoppingTrip[];
  online: boolean;
  onStart: () => Promise<unknown>;
  onEnd: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    void action()
      .catch(() => toast({ message: t("shopping.trip.failed") }))
      .finally(() => setBusy(false));
  };
  const mine = trips.find((trip) => trip.member.isYou);
  const others = trips.filter((trip) => !trip.member.isYou);
  const first = trips[0];
  const startButton = (
    <button
      type="button"
      disabled={!online || busy}
      onClick={() => act(onStart)}
      className="pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-[1.5px] border-brand bg-card px-4 text-base font-extrabold text-brand-ink disabled:border-line disabled:text-ink-2"
    >
      <Icon name="basket" size={20} />
      {online ? t("shopping.trip.start") : t("shopping.trip.offline")}
    </button>
  );
  if (!first) {
    return (
      <div className="flex flex-col gap-1.5">
        {startButton}
        <span className="mx-1 text-[13px] font-semibold text-ink-2">
          {t("shopping.trip.startHint")}
        </span>
      </div>
    );
  }
  const time = new Date(first.startedAt).toLocaleTimeString(language, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
    others.map((trip) => trip.member.name),
  );
  const line =
    others.length === 0
      ? t("shopping.trip.you", { time })
      : mine
        ? t("shopping.trip.manyWithYou", { names, time })
        : others.length === 1
          ? t("shopping.trip.one", { name: names, time })
          : t("shopping.trip.many", { names, time });
  return (
    <section
      aria-label={line}
      className="flex flex-col gap-2.5 rounded-2xl bg-basket p-3 motion-safe:animate-[fade-in_150ms_ease-out]"
    >
      <div className="flex items-center gap-2.5">
        <AvatarStack members={trips.map((trip) => trip.member)} />
        <output className="min-w-0 flex-1 text-[15px] font-extrabold leading-tight text-brand-ink">
          {line}
          <span className="mt-0.5 block text-xs font-semibold text-ink-2">
            {t("shopping.trip.joinHint")}
          </span>
        </output>
        {mine && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act(onEnd)}
            className="pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-brand px-4 text-[15px] font-extrabold text-white disabled:opacity-50"
          >
            <Icon name="check" size={18} />
            {t("shopping.trip.done")}
          </button>
        )}
      </div>
      {!mine && startButton}
    </section>
  );
}

/** Asked once when an entry goes in the basket and you have no trip running. */
function TripQuestion({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  const { t } = useTranslation();
  return (
    <Sheet label={t("shopping.trip.ask")} onClose={onNo}>
      <div className="flex items-center gap-3 px-1 pt-1">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-basket text-brand-ink">
          <Icon name="basket" size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[21px] font-extrabold leading-tight">{t("shopping.trip.ask")}</h2>
          <p className="mt-1 mb-0 text-sm font-semibold text-ink-2">{t("shopping.trip.askBody")}</p>
        </div>
      </div>
      <PrimaryButton icon="check" onClick={onYes}>
        {t("shopping.trip.yes")}
      </PrimaryButton>
      <button
        type="button"
        onClick={onNo}
        className="pressable min-h-12 rounded-2xl text-base font-extrabold text-ink-2"
      >
        {t("shopping.trip.no")}
      </button>
    </Sheet>
  );
}

function Group({
  title,
  icon = false,
  children,
}: {
  title: string;
  icon?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <SectionTitle>
        {icon && <Icon name="undo" size={15} />}
        {title}
      </SectionTitle>
      <div className="overflow-hidden rounded-2xl bg-card">{children}</div>
    </section>
  );
}

function Row({
  item,
  householdId,
  claims,
  onBasket,
}: {
  item: ShoppingItem;
  householdId: string;
  /** A trip runs, so members split the list. */
  claims: boolean;
  onBasket: () => void;
}) {
  const { t } = useTranslation();
  const { send } = useCommands(householdId);
  const claimable = claims && !item.checked;
  const claimer = claimable ? item.claimedBy : null;
  const undoable = useUndoable(householdId);
  const [open, setOpen] = useState(false);
  const setUnits = (units: number) => send(shoppingQuantityCommand(item, units));
  return (
    <div className="border-divider border-t first:border-t-0">
      <div className="flex min-h-[50px] items-center">
        <Checkbox
          checked={item.checked}
          onChange={() => {
            send(shoppingCheckCommand(item, !item.checked));
            if (!item.checked) onBasket();
          }}
          className="flex min-h-[50px] min-w-0 flex-1 cursor-pointer items-center gap-3 pl-3.5 text-base font-bold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[#4f9a73] has-[:focus-visible]:-outline-offset-2"
        >
          <span
            className={`min-w-0 flex-1 break-words ${item.checked ? "text-ink-2 line-through" : ""}`}
          >
            {item.name}
            {item.units > 1 && (
              <span className="ml-1 text-xs font-semibold text-ink-2">×{item.units}</span>
            )}
            {claimer && (
              <span
                data-hue={claimer.hue}
                className="mt-0.5 flex items-center gap-1.5 text-[13px] font-extrabold text-[var(--af)]"
              >
                <Avatar member={claimer} size={16} />
                {claimer.isYou
                  ? t("shopping.claim.you")
                  : t("shopping.claim.other", { name: claimer.name })}
              </span>
            )}
          </span>
          {item.addedBy ? (
            <Avatar member={item.addedBy} size={22} />
          ) : (
            item.source === "auto" && (
              <span className="text-xs font-semibold text-ink-2">{t("shopping.auto")}</span>
            )
          )}
        </Checkbox>
        {claimable && !item.claimedBy && (
          <button
            type="button"
            aria-label={t("shopping.claim.takeLabel", { name: item.name })}
            onClick={() => send(shoppingClaimCommand(item, true))}
            className="pressable ml-2 inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full border-[1.5px] border-line bg-card px-3 text-[13px] font-extrabold text-brand-ink"
          >
            {t("shopping.claim.take")}
          </button>
        )}
        {claimer?.isYou && (
          <button
            type="button"
            aria-label={t("shopping.claim.releaseLabel", { name: item.name })}
            onClick={() => send(shoppingClaimCommand(item, false))}
            className="pressable ml-2 inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[13px] font-extrabold text-ink-2"
          >
            {t("shopping.claim.release")}
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-label={t("shopping.more", { name: item.name })}
          onClick={() => setOpen(!open)}
          className="pressable flex size-12 shrink-0 items-center justify-center text-ink-3"
        >
          <Icon name={open ? "chevronUp" : "more"} size={20} />
        </button>
      </div>
      {open && (
        <div className="flex items-center gap-2 px-3.5 pb-3 pl-[50px] motion-safe:animate-[fade-in_150ms_ease-out]">
          <fieldset
            aria-label={t("shopping.quantity", { name: item.name })}
            className="m-0 flex min-w-0 items-center rounded-full border-0 bg-track p-0.5"
          >
            <button
              type="button"
              aria-label={t("add.fewer")}
              disabled={item.units <= 1}
              onClick={() => setUnits(item.units - 1)}
              className="flex size-11 items-center justify-center rounded-full text-ink-3 disabled:opacity-40"
            >
              <Icon name="minus" size={18} />
            </button>
            <output className="w-6 text-center text-base font-extrabold" aria-live="polite">
              {item.units}
            </output>
            <button
              type="button"
              aria-label={t("add.more")}
              onClick={() => setUnits(item.units + 1)}
              className="flex size-11 items-center justify-center rounded-full text-ink-3"
            >
              <Icon name="plus" size={18} />
            </button>
          </fieldset>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              undoable(shoppingRemoveCommand(item), t("shopping.removed", { name: item.name }));
            }}
            className="pressable ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl border-[1.5px] border-line px-3.5 text-sm font-extrabold text-danger-ink"
          >
            <Icon name="bin" size={16} />
            {t("shopping.remove")}
          </button>
        </div>
      )}
    </div>
  );
}
