import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { shoppingAddCommand, shoppingTarget } from "../data/commands";
import { useCommands, useFoods, useLoadFoods } from "../data/queries";
import { Icon } from "./Icon";
import {
  type FoodChoice,
  namedExactly,
  type ShoppingItem,
  splitQuantity,
  suggestFoods,
} from "./model";
import { Tile, useLanguage, useName } from "./parts";

type Option = { kind: "food"; food: FoodChoice } | { kind: "text"; text: string };

const keyOf = (option: Option) => (option.kind === "food" ? option.food.id : "text");

/**
 * The shopping list's add field. While someone types it suggests foods, so "zwi" puts Zwiebeln
 * on the list with one tap, and "2x zwi" puts two. Enter or + adds the highlighted suggestion,
 * or else what was typed: a food with exactly that name, or the text as written.
 */
export function ShoppingAdd({
  householdId,
  items,
}: {
  householdId: string;
  items: readonly ShoppingItem[];
}) {
  const { t } = useTranslation();
  const name = useName();
  const language = useLanguage();
  const { send } = useCommands(householdId);
  const foods = useFoods(householdId).data;
  const loadFoods = useLoadFoods(householdId);
  const [text, setText] = useState("");
  // The highlighted option by its key, so a list that reorders under it never moves the choice.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const { quantity, name: query } = splitQuantity(text);
  const suggestions = suggestFoods(foods ?? [], query, language);
  const exact = suggestions.some((food) => namedExactly(food.names, query));
  const options: Option[] = suggestions.map((food) => ({ kind: "food", food }));
  if (suggestions.length > 0 && !exact) options.push({ kind: "text", text: query });
  const active = options.findIndex((option) => keyOf(option) === activeKey);
  const open = !hidden && options.length > 0;
  const listed = new Map(items.flatMap((item) => (item.foodId ? [[item.foodId, item]] : [])));

  const clear = () => {
    setText("");
    setActiveKey(null);
    input.current?.focus();
  };
  const pick = (option: Option) => {
    const target = option.kind === "food" ? { food_id: option.food.id } : { text: option.text };
    send(shoppingAddCommand(target, quantity));
    clear();
  };

  /** What was typed is a food with exactly that name, or else a note. Before the catalog has
   * arrived that is not known yet, so the entry waits for it rather than become a note. */
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const chosen = options[active];
    if (chosen) return pick(chosen);
    if (!query) return;
    clear();
    const known = foods ?? (await loadFoods().catch(() => []));
    send(shoppingAddCommand(shoppingTarget(query, known), quantity));
  };

  const move = (step: number) => {
    const next = active < 0 && step < 0 ? options.length - 1 : active + step;
    const option = options[(next + options.length) % options.length];
    setActiveKey(option ? keyOf(option) : null);
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open || event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setHidden(true);
      setActiveKey(null);
    }
  };

  const status = (item: ShoppingItem) =>
    item.checked ? t("shopping.inBasket") : t("shopping.onList", { more: quantity });

  return (
    <div className="flex flex-col gap-1.5">
      <form onSubmit={(event) => void submit(event)} className="flex gap-2">
        <label className="flex h-[50px] flex-1 items-center rounded-[14px] border border-line bg-card px-3.5 focus-within:border-brand">
          <span className="sr-only">{t("shopping.addLabel")}</span>
          <input
            ref={input}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setActiveKey(null);
              setHidden(false);
            }}
            onKeyDown={keyDown}
            onFocus={() => setHidden(false)}
            onBlur={() => setHidden(true)}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            placeholder={t("shopping.addPlaceholder")}
            enterKeyHint="done"
            className="min-w-0 flex-1 bg-transparent text-base font-semibold text-ink outline-none placeholder:text-ink-2"
          />
        </label>
        <button
          type="submit"
          aria-label={t("shopping.addButton")}
          // Keeps the focus and the keyboard in the field between adds.
          onPointerDown={(event) => event.preventDefault()}
          className="pressable flex size-[50px] items-center justify-center rounded-[14px] bg-brand text-white"
        >
          <Icon name="plus" size={24} />
        </button>
      </form>
      <div
        id={listId}
        role="listbox"
        aria-label={t("shopping.suggestions")}
        hidden={!open}
        className="flex flex-col overflow-hidden rounded-2xl bg-card"
      >
        {open &&
          options.map((option, index) => {
            const item = option.kind === "food" ? listed.get(option.food.id) : undefined;
            return (
              <div
                key={keyOf(option)}
                id={`${listId}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                // Keeps the focus in the field, so a tap adds the item instead of closing the list.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(option)}
                // Never focused, since the field keeps the focus; Biome asks for it with onClick.
                onKeyDown={(event) => event.key === "Enter" && pick(option)}
                className={`flex min-h-12 cursor-pointer items-center gap-3 border-divider border-t px-3.5 py-1.5 text-base font-bold text-ink first:border-t-0 ${index === active ? "bg-brand-soft" : ""}`}
              >
                {option.kind === "food" ? (
                  <>
                    <Tile
                      short={option.food.short}
                      icon={option.food.icon}
                      tile={option.food.tile}
                      size="sm"
                      homemade={option.food.homemade}
                    />
                    <span className="min-w-0 flex-1 break-words">
                      {name(option.food.names)}
                      {quantity > 1 && (
                        <span className="ml-1 text-xs font-semibold text-ink-2">×{quantity}</span>
                      )}
                    </span>
                    {item && (
                      <span className="shrink-0 text-xs font-semibold text-ink-2">
                        {status(item)}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="flex size-[34px] shrink-0 items-center justify-center text-ink-2">
                      <Icon name="plus" size={18} />
                    </span>
                    <span className="min-w-0 flex-1 break-words text-ink-2">
                      {t("shopping.addText", { name: option.text })}
                      {quantity > 1 && (
                        <span className="ml-1 text-xs font-semibold">×{quantity}</span>
                      )}
                    </span>
                  </>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
