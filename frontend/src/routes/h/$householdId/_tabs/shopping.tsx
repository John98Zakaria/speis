import { createFileRoute, Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  shoppingAddCommand,
  shoppingCheckCommand,
  shoppingQuantityCommand,
  shoppingRemoveCommand,
  shoppingTarget,
} from "../../../../data/commands";
import { useCommands, useFoods, useShopping } from "../../../../data/queries";
import { FridgeCheckLink } from "../../../../ui/FridgeCheckLink";
import { Icon } from "../../../../ui/Icon";
import type { ShoppingItem } from "../../../../ui/model";
import { Avatar, PageTitle, SectionTitle, SkeletonList } from "../../../../ui/parts";
import { useUndoable } from "../../../../ui/toast";

export const Route = createFileRoute("/h/$householdId/_tabs/shopping")({
  component: Shopping,
});

function Shopping() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const shopping = useShopping(householdId);
  const { send } = useCommands(householdId);
  const foods = useFoods(householdId).data;
  const [text, setText] = useState("");
  const items = shopping.data ?? [];
  const open = items.filter((item) => !item.checked);
  const auto = open.filter((item) => item.source === "auto");
  const manual = open.filter((item) => item.source === "manual");
  const basket = items.filter((item) => item.checked);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = text.trim();
    if (!name) return;
    send(shoppingAddCommand(shoppingTarget(name, foods ?? [])));
    setText("");
  };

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
      <form onSubmit={submit} className="flex gap-2">
        <label className="flex h-[50px] flex-1 items-center rounded-[14px] border border-line bg-card px-3.5 focus-within:border-brand">
          <span className="sr-only">{t("shopping.addLabel")}</span>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("shopping.addPlaceholder")}
            enterKeyHint="done"
            className="min-w-0 flex-1 bg-transparent text-base font-semibold text-ink outline-none placeholder:text-ink-2"
          />
        </label>
        <button
          type="submit"
          aria-label={t("shopping.addButton")}
          className="pressable flex size-[50px] items-center justify-center rounded-[14px] bg-brand text-white"
        >
          <Icon name="plus" size={24} />
        </button>
      </form>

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
              {auto.map((item) => (
                <Row key={item.id} item={item} householdId={householdId} />
              ))}
            </Group>
          )}
          {manual.length > 0 && (
            <Group title={t("shopping.addedByHand")}>
              {manual.map((item) => (
                <Row key={item.id} item={item} householdId={householdId} />
              ))}
            </Group>
          )}
          {basket.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <SectionTitle>{t("shopping.basket", { count: basket.length })}</SectionTitle>
              <div className="overflow-hidden rounded-2xl bg-basket">
                {basket.map((item) => (
                  <Row key={item.id} item={item} householdId={householdId} />
                ))}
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
    </div>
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

function Row({ item, householdId }: { item: ShoppingItem; householdId: string }) {
  const { t } = useTranslation();
  const { send } = useCommands(householdId);
  const undoable = useUndoable(householdId);
  const [open, setOpen] = useState(false);
  const setUnits = (units: number) => send(shoppingQuantityCommand(item, units));
  return (
    <div className="border-divider border-t first:border-t-0">
      <div className="flex min-h-[50px] items-center">
        <label className="flex min-h-[50px] min-w-0 flex-1 cursor-pointer items-center gap-3 pl-3.5 text-base font-bold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[#4f9a73] has-[:focus-visible]:-outline-offset-2">
          <input
            type="checkbox"
            checked={item.checked}
            onChange={() => send(shoppingCheckCommand(item, !item.checked))}
            className="sr-only"
          />
          <span
            aria-hidden="true"
            className={`flex size-6 shrink-0 items-center justify-center rounded-lg border-2 transition-colors duration-150 ${item.checked ? "border-brand bg-brand text-white" : "border-[#8f978f]"}`}
          >
            {item.checked && <Icon name="check" size={16} strokeWidth={3} />}
          </span>
          <span
            className={`min-w-0 flex-1 break-words ${item.checked ? "text-ink-2 line-through" : ""}`}
          >
            {item.name}
            {item.units > 1 && (
              <span className="ml-1 text-xs font-semibold text-ink-2">×{item.units}</span>
            )}
          </span>
          {item.addedBy ? (
            <Avatar member={item.addedBy} size={22} />
          ) : (
            item.source === "auto" && (
              <span className="text-xs font-semibold text-ink-2">{t("shopping.auto")}</span>
            )
          )}
        </label>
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
