import { createFileRoute, Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { confirmCommand, setLevelCommand, takeOutCommand } from "../../../data/commands";
import { useCommands, useStock } from "../../../data/queries";
import { Icon, type IconName } from "../../../ui/Icon";
import { formatDayMonth, type Level, relativeDay, type StockItem } from "../../../ui/model";
import {
  Avatar,
  LevelBars,
  Tile,
  useBadge,
  useLanguage,
  useName,
  useToday,
} from "../../../ui/parts";
import { useToast } from "../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/check")({
  component: FridgeCheck,
});

const LOWER: Record<Level, Level | null> = { full: "half", half: "low", low: null };

function FridgeCheck() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const stock = useStock(householdId);
  const { send, undo } = useCommands(householdId);
  const toast = useToast();
  const name = useName();
  const [queue, setQueue] = useState<StockItem[] | null>(null);
  const [done, setDone] = useState(0);

  const lots =
    queue ??
    (stock.data
      ? stock.data
          .filter((item) => item.location.kind === "fridge")
          .sort((a, b) =>
            a.confirmedOn < b.confirmedOn ? -1 : a.confirmedOn > b.confirmedOn ? 1 : 0,
          )
      : null);
  if (lots && !queue) setQueue(lots);
  const current = lots?.[done];
  const total = lots?.length ?? 0;

  const answer = (kind: "still" | "less" | "gone") => {
    if (!current) return;
    const at = done;
    setDone(at + 1);
    if (kind === "still") {
      send(confirmCommand(current));
      return;
    }
    const lower = LOWER[current.level];
    const label = name(current.names);
    const commands =
      kind === "less" && lower
        ? [setLevelCommand(current, lower), confirmCommand(current)]
        : [takeOutCommand(current, "eaten", kind === "gone" ? current.units : 1)];
    send(...commands);
    toast({
      message:
        kind === "gone"
          ? t("check.goneDone", { name: label })
          : lower
            ? t("check.lessDone", { name: label, level: t(`level.${lower}`).toLowerCase() })
            : t("actions.done.eaten", { name: label }),
      undo: () => {
        for (const command of commands) undo(command.id);
        setDone(at);
      },
    });
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-canvas px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label={t("check.close")}
          onClick={() =>
            canGoBack
              ? router.history.back()
              : void router.navigate({ to: "/h/$householdId/inventory", params: { householdId } })
          }
          className="pressable flex size-11 items-center justify-center rounded-full bg-track text-ink-3"
        >
          <Icon name="close" size={22} />
        </button>
        <h1 className="m-0 text-lg font-extrabold">{t("check.title")}</h1>
        <span className="min-w-11 text-right text-[15px] font-extrabold text-brand-ink">
          {lots && current ? `${done + 1}/${total}` : ""}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={t("check.progress")}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-2 overflow-hidden rounded bg-line"
      >
        <div
          className="h-full rounded bg-brand transition-[width] duration-200"
          style={{ width: `${total ? (done / total) * 100 : 0}%` }}
        />
      </div>

      {!lots ? (
        <div className="h-[440px] animate-skeleton rounded-[28px] bg-card" />
      ) : current ? (
        <>
          <div className="relative h-[min(440px,52dvh)]">
            <div
              aria-hidden="true"
              className="absolute inset-x-6 top-6 -bottom-4 rounded-[28px] bg-line"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-3 top-3 -bottom-2 rounded-[28px] bg-track"
            />
            <CheckCard key={current.id} item={current} />
          </div>
          <div className="mt-2 flex gap-2.5">
            <BigButton
              icon="check"
              label={t("check.still")}
              className="bg-brand text-white"
              onClick={() => answer("still")}
            />
            <BigButton
              icon="down"
              label={t("check.less")}
              className="bg-[#fcebcc] text-[#6b4100]"
              onClick={() => answer("less")}
            />
            <BigButton
              icon="close"
              label={t("check.gone")}
              className="border-bar-off bg-card text-ink-3"
              onClick={() => answer("gone")}
            />
          </div>
        </>
      ) : (
        <div className="flex h-[min(440px,52dvh)] flex-col items-center justify-center gap-3 rounded-[28px] bg-card p-6 text-center">
          <span className="flex size-[88px] items-center justify-center rounded-full bg-brand-soft text-brand-ink">
            <Icon name="check" size={44} />
          </span>
          <h2 className="m-0 text-[26px] font-extrabold">
            {total > 0 ? t("check.doneTitle") : t("check.nothingTitle")}
          </h2>
          <p className="m-0 text-[15px] text-ink-2">
            {total > 0 ? t("check.doneBody", { count: total }) : t("check.nothingBody")}
          </p>
          {total > 0 && (
            <button
              type="button"
              onClick={() => {
                setQueue(null);
                setDone(0);
              }}
              className="pressable min-h-11 rounded-xl bg-brand-soft px-4.5 font-extrabold text-brand-ink"
            >
              {t("check.again")}
            </button>
          )}
        </div>
      )}

      <Link
        to="/h/$householdId/add"
        params={{ householdId }}
        className="inline-flex min-h-11 items-center gap-1.5 self-center rounded-xl px-2 text-[15px] font-extrabold text-brand-ink no-underline"
      >
        <Icon name="plus" size={18} />
        {t("check.addMissing")}
      </Link>
    </div>
  );
}

function CheckCard({ item }: { item: StockItem }) {
  const { t } = useTranslation();
  const name = useName()(item.names);
  const badge = useBadge()(item);
  const language = useLanguage();
  const today = useToday();
  return (
    <article className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 rounded-[28px] bg-card p-6 text-center shadow-[0_8px_24px_rgba(30,38,33,.10)] motion-safe:animate-[toast-in_180ms_ease-out]">
      <Tile name={name} tile={item.tile} size="card" />
      <h2 className="m-0 text-[28px] font-extrabold">
        {name}
        {item.units > 1 && <span className="font-semibold text-ink-2"> ×{item.units}</span>}
      </h2>
      <span className="inline-flex items-center gap-2.5 text-[15px] font-bold text-ink-3">
        <LevelBars level={item.level} large />
        {t(`level.${item.level}`)}
      </span>
      <span className="text-sm font-semibold text-ink-2">
        {item.openedOn
          ? t("stock.openedWhenCap", { when: relativeDay(item.openedOn, today, t, language) })
          : t("stock.sealed")}
        {" · "}
        {item.expiresOn && badge.caption
          ? `${badge.caption} ${formatDayMonth(item.expiresOn, language)}`
          : badge.label}
      </span>
      {item.addedBy && (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
          {t("check.addedBy")} <Avatar member={item.addedBy} size={22} />
        </span>
      )}
    </article>
  );
}

function BigButton({
  icon,
  label,
  className,
  onClick,
}: {
  icon: IconName;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`pressable flex min-h-[88px] flex-1 flex-col items-center justify-center gap-1.5 rounded-[20px] border-2 border-transparent text-base font-extrabold ${className}`}
    >
      <Icon name={icon} size={26} />
      {label}
    </button>
  );
}
