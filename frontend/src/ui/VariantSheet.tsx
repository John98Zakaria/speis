import { useState } from "react";
import { useTranslation } from "react-i18next";
import { VariantField } from "../add/DraftForm";
import { Sheet } from "../add/FoodSearch";
import { useVariantChips } from "../add/variants";
import { normalizeVariant } from "../data/apply";
import { setVariantCommand } from "../data/commands";
import { useFoodMap } from "../data/queries";
import type { StockItem } from "./model";
import { PrimaryButton, useName } from "./parts";
import { useUndoable } from "./toast";

const NO_VARIANTS: readonly string[] = [];

/** "Sorte ändern": gives a lot another variety, or none. A lot of that variety takes it in. */
export function VariantSheet({
  householdId,
  item,
  onClose,
}: {
  householdId: string;
  item: StockItem;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const undoable = useUndoable(householdId);
  const suggested = useFoodMap(householdId)?.get(item.foodId)?.variants ?? NO_VARIANTS;
  const chips = useVariantChips(householdId, item.foodId, suggested);
  const [text, setText] = useState(item.variant ?? "");
  const variant = normalizeVariant(text);
  const title = t("variant.title", { name: name(item.names) });

  const save = () => {
    onClose();
    undoable(
      setVariantCommand(item, variant),
      t("variant.changed", { name: name(item.names, variant) }),
    );
  };

  return (
    <Sheet label={title} onClose={onClose}>
      <form
        className="flex flex-col gap-[13px] overflow-y-auto"
        onSubmit={(event) => {
          event.preventDefault();
          if (variant !== item.variant) save();
        }}
      >
        <div>
          <h2 className="m-0 text-[21px] font-extrabold leading-tight">{title}</h2>
          <p className="mt-1 mb-0 text-sm font-semibold text-ink-2">
            {t("variant.now", { variant: item.variant ?? t("variant.none") })}
          </p>
        </div>
        <VariantField value={text} chips={chips} onChange={setText} />
        <PrimaryButton type="submit" icon="check" disabled={variant === item.variant}>
          {t("variant.save")}
        </PrimaryButton>
        <button
          type="button"
          onClick={onClose}
          className="-mt-1 -mb-1 min-h-11 self-center rounded-xl px-2 text-sm font-extrabold text-brand-ink"
        >
          {t("common.cancel")}
        </button>
      </form>
    </Sheet>
  );
}
