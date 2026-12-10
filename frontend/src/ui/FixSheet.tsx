import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FoodSearchPanel, Sheet } from "../add/FoodSearch";
import { storeName } from "../add/ReceiptStores";
import { createFoodCommand, setFoodCommand } from "../data/commands";
import { codeTail, lineName } from "../data/map";
import { useRememberedLinks } from "../data/queries";
import { Icon } from "./Icon";
import type { FoodChoice, LinkKey, RememberedLink, StockItem } from "./model";
import { useName } from "./parts";
import { useUndoable } from "./toast";

/** The amber mark of a link Speis guessed and nobody checked. */
export function GuessMark() {
  const { t } = useTranslation();
  return (
    <span
      role="img"
      aria-label={t("add.receipt.guessed")}
      title={t("add.receipt.guessed")}
      className="flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-fill text-xs font-extrabold text-amber-fill-ink"
    >
      ?
    </span>
  );
}

/** The household's link for a lot's code or line, once the list has loaded. */
export function useLinkOf(householdId: string, key: LinkKey | null): RememberedLink | undefined {
  const links = useRememberedLinks(householdId);
  if (!key) return undefined;
  return links?.find((link) => link.source === key.source && link.key === key.key);
}

/**
 * What a person calls a code or line, and the search title for it: "MEERSALZSCHINKEN" and "Was
 * ist MEERSALZSCHINKEN?", or for a line known only by its article number "Aldi-Artikel" and
 * "Was ist dieser Aldi-Artikel?".
 */
export function useLinkWords() {
  const { t } = useTranslation();
  const label = (name: string | null, store: string | null) =>
    name ?? t("fix.unnamed", { store: store ? storeName(store) : t("fix.receipt") });
  const title = (name: string | null, store: string | null) =>
    name ? t("fix.title", { name }) : t("fix.titleUnnamed", { what: label(null, store) });
  return { label, title };
}

/** A lot's code or line by its link's name, else the variety, else the last digits of a code. */
function sourceName(
  key: LinkKey,
  link: RememberedLink | undefined,
  variant: string | null,
): string | null {
  if (link) return link.name;
  if (key.source === "barcode") return variant ?? codeTail(key.key);
  return lineName(variant, key.key);
}

/** Where a lot came from, under "Nicht Salz?": "Vom Bon bei REWE" or "Gescannt: …0613". */
export function useSourceLine(householdId: string, item: StockItem): string | null {
  const { t } = useTranslation();
  const { label } = useLinkWords();
  const link = useLinkOf(householdId, item.source);
  if (!item.source) return null;
  if (item.source.source === "barcode") {
    return t("fix.scanned", { code: codeTail(item.source.key) });
  }
  return link?.store
    ? t("fix.fromReceiptAt", { store: storeName(link.store) })
    : t("fix.fromReceipt", { name: label(sourceName(item.source, link, item.variant), null) });
}

/** "Was ist MEERSALZSCHINKEN?" with the food search, for a lot or a remembered link. */
export function FixSearchSheet({
  householdId,
  title,
  source,
  onPick,
  onCreate,
  onClose,
  children,
}: {
  householdId: string;
  title: string;
  source: LinkKey["source"];
  onPick: (food: FoodChoice) => void;
  onCreate: (text: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Sheet label={title} onClose={onClose} tall>
      <div>
        <h2 className="m-0 text-[21px] font-extrabold leading-tight break-words">{title}</h2>
        <p className="mt-1 mb-0 text-sm font-semibold text-ink-2">
          {t(source === "barcode" ? "fix.hintCode" : "fix.hintLine")}
        </p>
      </div>
      <FoodSearchPanel
        householdId={householdId}
        initialQuery=""
        title={t("add.searchTitle.notThis")}
        onPick={onPick}
        onCreate={onCreate}
        onClose={onClose}
      />
      {children}
    </Sheet>
  );
}

/**
 * "Was ist MEERSALZSCHINKEN?": the lot is another food, or no food at all. Speis moves the lot
 * and links its code or line to the answer, with undo.
 */
export function FixLotSheet({
  householdId,
  item,
  onClose,
}: {
  householdId: string;
  item: StockItem & { source: LinkKey };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const undoable = useUndoable(householdId);
  const link = useLinkOf(householdId, item.source);
  const words = useLinkWords();
  const named = sourceName(item.source, link, item.variant);
  const store = link?.store ?? null;
  const what = words.label(named, store);
  const title = words.title(named, store);

  const move = (
    foodId: string | null,
    message: string,
    before: ReturnType<typeof createFoodCommand>[] = [],
  ) => {
    onClose();
    undoable(setFoodCommand(item, foodId), message, before);
  };
  const pick = (food: FoodChoice) =>
    food.id === item.foodId
      ? onClose()
      : move(food.id, t("fix.moved", { name: what, food: name(food.names) }));
  const create = (text: string) => {
    const created = createFoodCommand(text, { location_kind: item.location.kind });
    move(created.id, t("fix.moved", { name: what, food: created.name }), [created]);
  };

  return (
    <FixSearchSheet
      householdId={householdId}
      title={title}
      source={item.source.source}
      onPick={pick}
      onCreate={create}
      onClose={onClose}
    >
      <button
        type="button"
        onClick={() => move(null, t("fix.notFood", { name: what }))}
        className="pressable flex min-h-14 shrink-0 items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-line px-3.5 text-left text-base font-extrabold"
      >
        <Icon name="ban" className="text-ink-3" />
        <span className="flex-1">{t("add.receipt.notFood")}</span>
      </button>
    </FixSearchSheet>
  );
}
