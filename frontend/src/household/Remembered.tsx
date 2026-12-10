import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { FoodSearchPanel, Sheet } from "../add/FoodSearch";
import { storeName } from "../add/ReceiptStores";
import { createFoodCommand, forgetLinkCommand, relinkCommand } from "../data/commands";
import { codeTail, localDate } from "../data/map";
import { useCommands } from "../data/queries";
import type { Command } from "../data/speis";
import { GuessMark } from "../ui/FixSheet";
import { Icon } from "../ui/Icon";
import { type FoodChoice, type RememberedLink, relativeDay } from "../ui/model";
import { Tile, useLanguage, useName, useToday } from "../ui/parts";
import { useToast } from "../ui/toast";

/** "REWE" for a line, "…1621" for a code. */
function whereFrom(link: RememberedLink): string | null {
  if (link.source === "barcode") return codeTail(link.key);
  return link.store ? storeName(link.store) : null;
}

function useWhen(): (link: RememberedLink) => string {
  const { t } = useTranslation();
  const today = useToday();
  const language = useLanguage();
  return (link) => relativeDay(localDate(link.linkedAt), today, t, language);
}

function LinkTile({ link }: { link: RememberedLink }) {
  if (link.food)
    return <Tile short={link.food.short} icon={link.food.icon} tile={link.food.tile} />;
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-chip text-ink-3">
      <Icon name="ban" />
    </span>
  );
}

/** "Salz · REWE · Anna, heute": what it becomes, where it is from, and who linked it when. */
export function LinkRow({ link, onOpen }: { link: RememberedLink; onOpen: () => void }) {
  const { t } = useTranslation();
  const name = useName();
  const when = useWhen();
  const food = link.food ? name(link.food.names) : t("remembers.notFood");
  const where = whereFrom(link);
  const who = `${link.linkedBy?.name ?? t("remembers.formerMember")}, ${when(link)}`;
  return (
    <li className="border-divider border-t first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        className="pressable flex min-h-16 w-full items-center gap-3 px-3.5 py-2 text-left"
      >
        <LinkTile link={link} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-extrabold">{link.name}</span>
          <span className="flex min-w-0 items-center gap-1 text-[13px] font-semibold text-ink-2">
            {link.source === "barcode" && <Icon name="barcode" size={14} className="shrink-0" />}
            <span className="truncate">
              <b className="font-extrabold text-ink-3">{food}</b>
              {where && ` · ${where}`} · {who}
            </span>
          </span>
        </span>
        {!link.picked && <GuessMark />}
        <Icon name="chevronRight" className="shrink-0 text-ink-2" />
      </button>
    </li>
  );
}

function SheetButton({
  icon,
  tone = "text-ink-3",
  onClick,
  children,
  hint,
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  tone?: string;
  onClick: () => void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable flex min-h-14 items-center gap-3 rounded-2xl bg-card px-3.5 py-2 text-left text-base font-extrabold"
    >
      <Icon name={icon} className={tone} />
      <span className={`min-w-0 flex-1 ${tone === "text-danger-ink" ? tone : ""}`}>
        <span className="block break-words">{children}</span>
        {hint && <span className="block text-[13px] font-semibold text-ink-2">{hint}</span>}
      </span>
    </button>
  );
}

/**
 * A tap on a remembered code or line: what it becomes now, then the fixes. Each one changes the
 * link for the next scan or receipt, never stock already added, and offers undo.
 */
export function LinkSheet({
  householdId,
  link,
  onClose,
}: {
  householdId: string;
  link: RememberedLink;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const when = useWhen();
  const toast = useToast();
  const { send, undo } = useCommands(householdId);
  const [searching, setSearching] = useState(false);
  const kind = t(`remembers.kind.${link.source}`);
  const where = link.source === "receipt_line" && link.store ? storeName(link.store) : null;
  const title = link.name;

  const act = (command: Command, message: string, before: Command[] = []) => {
    onClose();
    send(...before, command);
    toast({ message, undo: () => undo(command.id) });
  };
  const relinkTo = (food: FoodChoice) =>
    act(
      relinkCommand(link, food.id),
      t("remembers.relinked", { name: link.name, food: name(food.names) }),
    );
  const create = (text: string) => {
    const created = createFoodCommand(text);
    act(
      relinkCommand(link, created.id),
      t("remembers.relinked", { name: link.name, food: created.name }),
      [created],
    );
  };

  if (searching) {
    return (
      <Sheet label={t("fix.title", { name: title })} onClose={onClose} tall>
        <div>
          <h2 className="m-0 text-[21px] font-extrabold leading-tight break-words">
            {t("fix.title", { name: title })}
          </h2>
          <p className="mt-1 mb-0 text-sm font-semibold text-ink-2">
            {t(link.source === "barcode" ? "fix.hintCode" : "fix.hintLine")}
          </p>
        </div>
        <FoodSearchPanel
          householdId={householdId}
          initialQuery=""
          title={t("add.searchTitle.notThis")}
          onPick={relinkTo}
          onCreate={create}
          onClose={() => setSearching(false)}
        />
      </Sheet>
    );
  }

  const who = link.linkedBy?.name;
  const story = link.picked
    ? who
      ? t("remembers.picked", { name: who, when: when(link) })
      : t("remembers.pickedNobody", { when: when(link) })
    : who
      ? t("remembers.kept", { name: who, when: when(link) })
      : t("remembers.keptNobody", { when: when(link) });

  return (
    <Sheet label={title} onClose={onClose}>
      <div className="flex flex-col gap-3 overflow-y-auto">
        <div className="mx-1">
          <span className="text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
            {[kind, where ?? (link.source === "barcode" ? codeTail(link.key) : null)]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <h2 className="m-0 mt-0.5 text-[21px] font-extrabold leading-tight break-words">
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-card p-3.5">
          <LinkTile link={link} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
              {t("remembers.becomes")}
            </span>
            <span className="block text-xl font-extrabold break-words">
              {link.food ? name(link.food.names) : t("remembers.notFood")}
            </span>
          </span>
          {!link.picked && <GuessMark />}
        </div>
        <p className="mx-1 my-0 text-sm font-semibold text-ink-2">{story}</p>
        <div className="flex flex-col gap-1.5">
          {!link.picked && link.food && (
            <SheetButton
              icon="check"
              tone="text-brand-ink"
              onClick={() =>
                act(
                  relinkCommand(link, link.food?.id ?? null),
                  t("remembers.confirmed", { name: link.name }),
                )
              }
            >
              {t("remembers.right")}
            </SheetButton>
          )}
          <SheetButton icon="search" tone="text-brand-ink" onClick={() => setSearching(true)}>
            {link.food ? t("remembers.other") : t("remembers.isFood")}
          </SheetButton>
          {link.source === "receipt_line" && link.food && (
            <SheetButton
              icon="ban"
              onClick={() =>
                act(relinkCommand(link, null), t("remembers.notFoodNow", { name: link.name }))
              }
            >
              {t("remembers.notFood")}
            </SheetButton>
          )}
          <SheetButton
            icon="bin"
            tone="text-danger-ink"
            hint={t("remembers.forgetHint")}
            onClick={() =>
              act(forgetLinkCommand(link), t("remembers.forgotten", { name: link.name }))
            }
          >
            {t("remembers.forget")}
          </SheetButton>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mt-1 -mb-1 min-h-11 self-center rounded-xl px-2 text-sm font-extrabold text-brand-ink"
        >
          {t("common.cancel")}
        </button>
      </div>
    </Sheet>
  );
}
