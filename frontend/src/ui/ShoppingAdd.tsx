import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type ShoppingTarget, shoppingAddCommand, shoppingTarget } from "../data/commands";
import { useCommands, useFoods } from "../data/queries";
import { Icon } from "./Icon";
import { type FoodChoice, namedExactly, type ShoppingItem, suggestFoods } from "./model";
import { Tile, useName } from "./parts";

type Option = { kind: "food"; food: FoodChoice } | { kind: "text"; text: string };

/**
 * The shopping list's add field. While someone types it suggests foods, so "zwi" puts Zwiebeln
 * on the list with one tap. Enter adds the highlighted suggestion, or else what was typed: a
 * food with exactly that name, or the text as written.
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
  const { send } = useCommands(householdId);
  const foods = useFoods(householdId).data;
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [hidden, setHidden] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const query = text.trim();
  const suggestions = hidden ? [] : suggestFoods(foods ?? [], query);
  const exact = suggestions.some((food) => namedExactly(food.names, query));
  const options: Option[] = suggestions.map((food) => ({ kind: "food", food }));
  if (suggestions.length > 0 && !exact) options.push({ kind: "text", text: query });
  const open = options.length > 0;
  const listed = new Map(items.flatMap((item) => (item.foodId ? [[item.foodId, item]] : [])));

  const add = (target: ShoppingTarget) => {
    send(shoppingAddCommand(target));
    setText("");
    setActive(-1);
    input.current?.focus();
  };
  const pick = (option: Option) =>
    add(option.kind === "food" ? { food_id: option.food.id } : { text: option.text });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const chosen = options[active];
    if (chosen) pick(chosen);
    else if (query) add(shoppingTarget(query, foods ?? []));
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index <= 0 ? options.length - 1 : index - 1));
    } else if (event.key === "Escape") {
      event.preventDefault();
      setHidden(true);
      setActive(-1);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <form onSubmit={submit} className="flex gap-2">
        <label className="flex h-[50px] flex-1 items-center rounded-[14px] border border-line bg-card px-3.5 focus-within:border-brand">
          <span className="sr-only">{t("shopping.addLabel")}</span>
          <input
            ref={input}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setActive(-1);
              setHidden(false);
            }}
            onKeyDown={keyDown}
            onFocus={() => setHidden(false)}
            onBlur={() => setHidden(true)}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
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
      <div
        id={listId}
        role="listbox"
        aria-label={t("shopping.suggestions")}
        hidden={!open}
        className="flex flex-col overflow-hidden rounded-2xl bg-card"
      >
        {options.map((option, index) => {
          const item = option.kind === "food" ? listed.get(option.food.id) : undefined;
          return (
            <div
              key={option.kind === "food" ? option.food.id : "text"}
              id={`${listId}-${index}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              // Keeps the focus in the field, so a tap adds the item instead of closing the list.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option)}
              onKeyDown={(event) => event.key === "Enter" && pick(option)}
              className={`flex min-h-12 cursor-pointer items-center gap-3 border-divider border-t px-3.5 py-1.5 text-base font-bold text-ink first:border-t-0 ${index === active ? "bg-brand-soft" : ""}`}
            >
              {option.kind === "food" ? (
                <>
                  <Tile
                    short={option.food.short}
                    tile={option.food.tile}
                    size="sm"
                    homemade={option.food.homemade}
                  />
                  <span className="min-w-0 flex-1 break-words">{name(option.food.names)}</span>
                  {item && (
                    <span className="shrink-0 text-xs font-semibold text-ink-2">
                      {item.checked ? t("shopping.inBasket") : t("shopping.onList")}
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
