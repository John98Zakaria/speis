import { useNavigate, useRouter } from "@tanstack/react-router";
import { type FormEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createFoodCommand } from "../data/commands";
import { useCommands, useFoods } from "../data/queries";
import { Icon } from "../ui/Icon";
import { type FoodChoice, searchFoods } from "../ui/model";
import { useName } from "../ui/parts";
import { useToast } from "../ui/toast";
import { Stepper } from "./CookSheet";
import {
  deleteRecipeCommand,
  type Ingredient,
  type Recipe,
  type RecipeDraft,
  saveRecipeCommand,
} from "./model";
import { RoundButton } from "./parts";

const EMPTY: RecipeDraft = { name: "", servings: 2, steps: "", ingredients: [] };

/** Name, portions, ingredients with amounts and staple switches, and free steps. */
export function RecipeForm({
  householdId,
  recipeId,
  recipe,
}: {
  householdId: string;
  recipeId: string;
  recipe: Recipe | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const toast = useToast();
  const { send } = useCommands(householdId);
  const [draft, setDraft] = useState<RecipeDraft>(recipe ?? EMPTY);
  const ids = useId();
  const change = (patch: Partial<RecipeDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setIngredient = (foodId: string, patch: Partial<Ingredient>) =>
    change({
      ingredients: draft.ingredients.map((i) => (i.foodId === foodId ? { ...i, ...patch } : i)),
    });

  const leave = () =>
    router.history.canGoBack()
      ? router.history.back()
      : void navigate({ to: "/h/$householdId/recipes", params: { householdId } });

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    send(saveRecipeCommand(recipeId, draft));
    void navigate({
      to: "/h/$householdId/recipe/$recipeId",
      params: { householdId, recipeId },
      replace: true,
    });
  };

  const remove = () => {
    if (!recipe) return;
    send(deleteRecipeCommand(recipeId));
    toast({
      message: t("recipes.edit.deleted", { name: recipe.name }),
      undo: () => send(saveRecipeCommand(recipeId, recipe)),
    });
    void navigate({ to: "/h/$householdId/recipes", params: { householdId }, replace: true });
  };

  return (
    <form
      onSubmit={save}
      className="mx-auto flex min-h-dvh max-w-md flex-col gap-3 bg-canvas px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[calc(112px+env(safe-area-inset-bottom))]"
    >
      <div className="flex items-center gap-2.5">
        <RoundButton label={t("recipes.edit.cancel")} icon="close" onClick={leave} />
        <h1 className="m-0 text-[22px] font-extrabold">
          {recipe ? t("recipes.edit.title") : t("recipes.edit.titleNew")}
        </h1>
      </div>

      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label htmlFor={`${ids}-name`} className={LABEL}>
            {t("recipes.edit.name")}
          </label>
          <input
            id={`${ids}-name`}
            value={draft.name}
            maxLength={80}
            required
            placeholder={t("recipes.edit.namePlaceholder")}
            onChange={(event) => change({ name: event.target.value })}
            className="h-[52px] w-full rounded-[14px] border-[1.5px] border-line bg-card px-3.5 text-[17px] font-bold text-ink outline-none placeholder:font-semibold placeholder:text-ink-2 focus:border-brand"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>{t("recipes.edit.portions")}</span>
          <span className="flex h-[52px] items-center rounded-[14px] border-[1.5px] border-line bg-card px-1">
            <Stepper
              value={draft.servings}
              onChange={(servings) => change({ servings })}
              fewer={t("recipes.cook.fewer")}
              more={t("recipes.cook.more")}
              compact
            />
          </span>
        </div>
      </div>

      <section className="flex flex-col gap-1.5">
        <div className={`${LABEL} mr-2.5 flex gap-2`}>
          <span className="flex-1">{t("recipes.edit.ingredients")}</span>
          <span className="w-[120px] normal-case tracking-normal">{t("recipes.edit.amount")}</span>
          <span className="w-11 text-center normal-case tracking-normal">
            {t("recipes.edit.staple")}
          </span>
        </div>
        <Ingredients
          householdId={householdId}
          ingredients={draft.ingredients}
          onChange={setIngredient}
          onRemove={(foodId) =>
            change({ ingredients: draft.ingredients.filter((i) => i.foodId !== foodId) })
          }
          onAdd={(ingredient) => change({ ingredients: [...draft.ingredients, ingredient] })}
        />
      </section>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${ids}-steps`} className={LABEL}>
          {t("recipes.edit.steps")}
        </label>
        <textarea
          id={`${ids}-steps`}
          value={draft.steps}
          maxLength={4000}
          rows={4}
          onChange={(event) => change({ steps: event.target.value })}
          className="min-h-[76px] resize-y rounded-[14px] border-[1.5px] border-line bg-card px-3.5 py-2.5 text-sm font-semibold leading-[1.4] text-ink outline-none focus:border-brand"
        />
      </div>

      {recipe && (
        <button
          type="button"
          onClick={remove}
          className="pressable mt-1 inline-flex min-h-11 items-center justify-center gap-2 self-center px-4 text-[15px] font-extrabold text-danger-ink"
        >
          <Icon name="bin" size={18} />
          {t("recipes.edit.delete")}
        </button>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-md bg-gradient-to-t from-canvas from-70% to-transparent px-4 pt-6 pb-[max(28px,env(safe-area-inset-bottom))]">
        <button
          type="submit"
          disabled={!draft.name.trim()}
          className="pressable flex min-h-14 w-full items-center justify-center rounded-[18px] bg-brand text-[17px] font-extrabold text-white disabled:opacity-50"
        >
          {t("recipes.edit.save")}
        </button>
      </div>
    </form>
  );
}

const LABEL = "mx-1 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3";

const SMALL_INPUT =
  "h-[38px] w-[120px] shrink-0 rounded-[10px] border-[1.5px] border-line bg-canvas px-2.5 text-sm font-semibold text-ink outline-none placeholder:text-ink-2 focus:border-brand";

function Ingredients({
  householdId,
  ingredients,
  onChange,
  onRemove,
  onAdd,
}: {
  householdId: string;
  ingredients: readonly Ingredient[];
  onChange: (foodId: string, patch: Partial<Ingredient>) => void;
  onRemove: (foodId: string) => void;
  onAdd: (ingredient: Ingredient) => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const foods = useFoods(householdId).data ?? [];
  const { send } = useCommands(householdId);
  const byId = new Map(foods.map((f) => [f.id, f]));
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [amount, setAmount] = useState("");
  const [staple, setStaple] = useState(false);
  const used = new Set(ingredients.map((i) => i.foodId));
  const text = query.trim();
  const found = text ? searchFoods(foods, text).filter((f) => !used.has(f.id)) : [];
  const exact = found.some((f) =>
    Object.values(f.names).some((n) => n.toLowerCase() === text.toLowerCase()),
  );

  const pick = (food: FoodChoice) => {
    onAdd({ foodId: food.id, amount: amount.trim(), staple });
    setQuery("");
    setAmount("");
    setStaple(false);
    input.current?.focus();
  };
  const create = () => {
    const command = createFoodCommand(text);
    send(command);
    onAdd({ foodId: command.id, amount: amount.trim(), staple });
    setQuery("");
    setAmount("");
    setStaple(false);
  };

  return (
    <>
      <div className="overflow-hidden rounded-2xl bg-card">
        {ingredients.map((ingredient) => {
          const food = byId.get(ingredient.foodId);
          const label = food ? name(food.names) : t("recipes.detail.unknownFood");
          return (
            <div
              key={ingredient.foodId}
              className="flex min-h-[52px] items-center gap-2 border-divider border-t py-1.5 pr-2.5 pl-3 first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onRemove(ingredient.foodId)}
                  aria-label={t("recipes.edit.remove", { name: label })}
                  className="inline-flex h-[34px] max-w-full items-center gap-1.5 rounded-full bg-brand-soft pr-2.5 pl-3 text-[15px] font-extrabold text-brand-ink"
                >
                  <span className="truncate">{label}</span>
                  <Icon name="close" size={14} />
                </button>
              </span>
              <input
                value={ingredient.amount}
                maxLength={40}
                placeholder={t("recipes.edit.any")}
                aria-label={t("recipes.edit.amountFor", { name: label })}
                onChange={(event) => onChange(ingredient.foodId, { amount: event.target.value })}
                className={SMALL_INPUT}
              />
              <Switch
                checked={ingredient.staple}
                label={t("recipes.edit.stapleFor", { name: label })}
                onChange={(value) => onChange(ingredient.foodId, { staple: value })}
              />
            </div>
          );
        })}
        <div className="flex flex-col gap-2 border-divider border-t pt-2 pr-2.5 pb-2.5 pl-3 first:border-t-0">
          <div className="flex items-center gap-2">
            <input
              ref={input}
              value={query}
              maxLength={60}
              aria-label={t("recipes.edit.newIngredient")}
              placeholder={t("recipes.edit.newPlaceholder")}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const first = found[0];
                if (first) pick(first);
                else if (text) create();
              }}
              className="h-[38px] min-w-0 flex-1 rounded-[10px] border-2 border-brand bg-card px-2.5 text-[15px] font-bold text-ink outline-none placeholder:font-semibold placeholder:text-ink-2"
            />
            <input
              value={amount}
              maxLength={40}
              placeholder={t("recipes.edit.any")}
              aria-label={t("recipes.edit.amount")}
              onChange={(event) => setAmount(event.target.value)}
              className={SMALL_INPUT}
            />
            <Switch checked={staple} label={t("recipes.edit.staple")} onChange={setStaple} />
          </div>
          {text && (
            <div
              role="listbox"
              aria-label={t("recipes.edit.suggestions")}
              className="flex flex-wrap gap-1.5"
            >
              {found.slice(0, 4).map((food, index) => (
                <button
                  key={food.id}
                  type="button"
                  role="option"
                  aria-selected={index === 0}
                  onClick={() => pick(food)}
                  className={`pressable inline-flex min-h-9 items-center rounded-full border-[1.5px] bg-card px-3.5 text-sm font-bold ${index === 0 ? "border-brand text-brand-ink" : "border-line text-ink"}`}
                >
                  {name(food.names)}
                </button>
              ))}
              {!exact && (
                <button
                  type="button"
                  role="option"
                  aria-selected={found.length === 0}
                  onClick={create}
                  className="pressable inline-flex min-h-9 items-center rounded-full border-[1.5px] border-dashed border-line bg-card px-3.5 text-sm font-bold text-ink"
                >
                  {t("recipes.edit.createFood", { name: text })}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => input.current?.focus()}
        className="pressable flex min-h-11 items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-bar-off bg-transparent text-sm font-extrabold text-brand-ink"
      >
        <Icon name="plus" size={16} />
        {t("recipes.edit.addIngredient")}
      </button>
    </>
  );
}

function Switch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-11 shrink-0 rounded-[14px] transition-colors ${checked ? "bg-brand" : "bg-bar-off"}`}
    >
      <span
        className={`absolute top-[3px] size-[22px] rounded-full bg-white transition-[left] ${checked ? "left-[19px]" : "left-[3px]"}`}
      />
    </button>
  );
}
