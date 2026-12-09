import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFoods } from "../data/queries";
import { Icon } from "../ui/Icon";
import { type FoodChoice, searchFoods } from "../ui/model";
import { SKELETON_KEYS, Tile, useName } from "../ui/parts";

/** A sheet over the add screen. Closes on Escape and on the backdrop. */
export function Sheet({
  label,
  onClose,
  children,
  tall = false,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-md flex-col justify-end">
      <button
        type="button"
        aria-label={label}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/45 motion-safe:animate-[fade-in_150ms_ease-out]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`relative flex flex-col gap-3 rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-[max(16px,env(safe-area-inset-bottom))] text-ink motion-safe:animate-[toast-in_180ms_ease-out] ${tall ? "h-[88dvh]" : "max-h-[80dvh]"}`}
      >
        <span aria-hidden="true" className="h-[5px] w-10 self-center rounded-[3px] bg-bar-off" />
        {children}
      </section>
    </div>
  );
}

export function FoodGrid({
  foods,
  onPick,
  limit = 8,
}: {
  foods: readonly FoodChoice[];
  onPick: (food: FoodChoice) => void;
  limit?: number;
}) {
  const name = useName();
  return (
    <div className="grid grid-cols-4 gap-2">
      {foods.slice(0, limit).map((food) => (
        <button
          key={food.id}
          type="button"
          onClick={() => onPick(food)}
          className="pressable flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-card px-1 text-[13px] font-bold text-ink"
        >
          <Tile short={food.short} tile={food.tile} homemade={food.homemade} />
          <span className="w-full line-clamp-2 break-words hyphens-auto text-center leading-tight">
            {name(food.names)}
          </span>
        </button>
      ))}
    </div>
  );
}

export function FoodGridSkeleton() {
  return (
    <div className="grid grid-cols-4 gap-2" aria-busy="true">
      {SKELETON_KEYS.map((key) => (
        <span key={key} className="h-[84px] animate-skeleton rounded-2xl bg-card" />
      ))}
    </div>
  );
}

type SearchProps = {
  householdId: string;
  initialQuery: string;
  title: string;
  onPick: (food: FoodChoice) => void;
  /** Names a new food on its own screen. */
  onCreate: (text: string) => void;
  /** What a new food is called before anything is typed, such as the scanned product's name. */
  newName?: string;
  onClose: () => void;
};

/** Food search in a sheet of its own, over a screen that has no sheet to search in. */
export function FoodSearch(props: SearchProps) {
  return (
    <Sheet label={props.title} onClose={props.onClose} tall>
      <FoodSearchPanel {...props} />
    </Sheet>
  );
}

/** The search field, a new food and the matches, inside whatever sheet is open. */
export function FoodSearchPanel({
  householdId,
  initialQuery,
  title,
  onPick,
  onCreate,
  newName,
  onClose,
}: SearchProps) {
  const { t } = useTranslation();
  const foods = useFoods(householdId).data;
  const [query, setQuery] = useState(initialQuery);
  const input = useRef<HTMLInputElement>(null);
  const text = query.trim();

  useEffect(() => input.current?.focus(), []);

  return (
    <>
      <div className="flex items-center gap-2">
        <label className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-[14px] border border-line bg-card px-3.5 text-ink-2 focus-within:border-brand">
          <Icon name="search" />
          <span className="sr-only">{title}</span>
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                // The sheet around it would close on the same key.
                event.stopPropagation();
                onClose();
              }
              if (event.key === "Enter") pickFirst(foods ?? [], query, onPick, onCreate);
            }}
            placeholder={t("add.searchPlaceholder")}
            enterKeyHint="go"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base font-semibold text-ink outline-none placeholder:text-ink-2"
          />
        </label>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 shrink-0 rounded-xl px-2 font-extrabold text-brand-ink"
        >
          {t("common.cancel")}
        </button>
      </div>
      <div className="-mx-4 flex-1 overflow-y-auto px-4 pb-2">
        {!foods ? (
          <FoodGridSkeleton />
        ) : text === "" ? (
          <>
            {newName && (
              <ul className="m-0 mb-3 list-none overflow-hidden rounded-2xl bg-card p-0">
                <CreateRow
                  label={t("add.createFood", { name: newName })}
                  onClick={() => onCreate(newName)}
                />
              </ul>
            )}
            <h2 className="mx-1 mt-1 mb-2 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink-3">
              {t("add.frequent")}
            </h2>
            <FoodGrid foods={foods} onPick={onPick} limit={16} />
          </>
        ) : (
          <FoodMatches foods={foods} query={query} onPick={onPick} onCreate={onCreate} />
        )}
      </div>
    </>
  );
}

/** Enter picks the best match, or names a new food when nothing matches. */
export function pickFirst(
  foods: readonly FoodChoice[],
  query: string,
  onPick: (food: FoodChoice) => void,
  onCreate: (text: string) => void,
) {
  const first = searchFoods(foods, query)[0];
  if (first) onPick(first);
  else if (query.trim()) onCreate(query.trim());
}

/** The foods matching what was typed, and a new food when none is called exactly that. */
export function FoodMatches({
  foods,
  query,
  onPick,
  onCreate,
}: {
  foods: readonly FoodChoice[];
  query: string;
  onPick: (food: FoodChoice) => void;
  onCreate: (text: string) => void;
}) {
  const { t } = useTranslation();
  const name = useName();
  const text = query.trim();
  const matches = searchFoods(foods, query);
  const exact = matches.some((food) =>
    Object.values(food.names).some((n) => n.toLowerCase() === text.toLowerCase()),
  );
  return (
    <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl bg-card p-0">
      {matches.slice(0, 20).map((food) => (
        <li key={food.id} className="border-divider border-t first:border-t-0">
          <button
            type="button"
            onClick={() => onPick(food)}
            className="flex min-h-14 w-full items-center gap-3 px-3.5 text-left text-base font-bold text-ink"
          >
            <Tile short={food.short} tile={food.tile} size="md" homemade={food.homemade} />
            <span className="flex-1">
              {name(food.names)}
              <span className="block text-xs font-semibold text-ink-2">
                {t(`category.${food.category}`)}
              </span>
            </span>
          </button>
        </li>
      ))}
      {!exact && (
        <CreateRow label={t("add.createFood", { name: text })} onClick={() => onCreate(text)} />
      )}
    </ul>
  );
}

function CreateRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <li className="border-divider border-t first:border-t-0">
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full items-center gap-3 px-3.5 text-left text-base font-extrabold text-brand-ink"
      >
        <span className="flex size-[38px] items-center justify-center rounded-[11px] bg-brand-soft">
          <Icon name="plus" />
        </span>
        {label}
      </button>
    </li>
  );
}
