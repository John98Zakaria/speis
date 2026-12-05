import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { type RecipeMatch, suggestions } from "../../../../recipes/model";
import { HomeLine, SoonPills, useRecipeMatches } from "../../../../recipes/parts";
import { Icon } from "../../../../ui/Icon";
import { PageTitle, SectionTitle, SkeletonList } from "../../../../ui/parts";

export const Route = createFileRoute("/h/$householdId/_tabs/recipes")({
  component: Recipes,
});

function Recipes() {
  const { t } = useTranslation();
  const { householdId } = Route.useParams();
  const matches = useRecipeMatches(householdId);
  const suggested = suggestions(matches ?? []);
  const rest = (matches ?? []).filter((m) => !suggested.includes(m));

  return (
    <div className="flex flex-col gap-3 px-4 pt-[max(24px,env(safe-area-inset-top))]">
      <header className="mx-1 flex items-center justify-between gap-2">
        <PageTitle>{t("recipes.title")}</PageTitle>
        {matches && matches.length > 0 && (
          <Link
            to="/h/$householdId/recipe/new"
            params={{ householdId }}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-soft px-3.5 text-sm font-extrabold text-brand-ink no-underline"
          >
            <Icon name="plus" size={18} />
            {t("recipes.new")}
          </Link>
        )}
      </header>

      {!matches ? (
        <SkeletonList count={4} />
      ) : matches.length === 0 ? (
        <NoRecipes householdId={householdId} />
      ) : (
        <>
          {suggested.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <SectionTitle>{t("recipes.usesExpiring")}</SectionTitle>
              {suggested.map((match) => (
                <SuggestedCard key={match.recipe.id} match={match} householdId={householdId} />
              ))}
            </section>
          )}
          {rest.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <SectionTitle>{t("recipes.all")}</SectionTitle>
              <div className="overflow-hidden rounded-2xl bg-card">
                {rest.map((match) => (
                  <Link
                    key={match.recipe.id}
                    to="/h/$householdId/recipe/$recipeId"
                    params={{ householdId, recipeId: match.recipe.id }}
                    className="flex min-h-14 items-center gap-3 border-divider border-t px-3.5 py-2 text-ink no-underline first:border-t-0"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-bold">
                        {match.recipe.name}
                      </span>
                      <span className="mt-px flex">
                        <HomeLine match={match} />
                      </span>
                    </span>
                    <Icon name="chevronRight" size={18} className="text-ink-2" />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function SuggestedCard({ match, householdId }: { match: RecipeMatch; householdId: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/h/$householdId/recipe/$recipeId"
      params={{ householdId, recipeId: match.recipe.id }}
      className="pressable flex flex-col gap-[7px] rounded-2xl bg-card px-3.5 py-3 text-ink no-underline"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[17px] font-extrabold">{match.recipe.name}</span>
        <span className="whitespace-nowrap text-[13px] font-semibold text-ink-2">
          {t("recipes.portions", { count: match.recipe.servings })}
        </span>
      </span>
      <SoonPills match={match} />
      <HomeLine match={match} />
    </Link>
  );
}

function NoRecipes({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 px-3 pt-6 text-center">
        <span className="flex size-[104px] items-center justify-center rounded-full bg-brand-soft text-brand">
          <Icon name="book" size={52} strokeWidth={1.6} />
        </span>
        <h2 className="m-0 text-[26px] font-extrabold leading-[1.15]">
          {t("recipes.empty.title")}
        </h2>
        <p className="m-0 max-w-[320px] text-base text-ink-2">{t("recipes.empty.body")}</p>
      </div>
      <Link
        to="/h/$householdId/recipe/new"
        params={{ householdId }}
        className="pressable flex min-h-[58px] items-center justify-center gap-2.5 rounded-[18px] bg-brand text-lg font-extrabold text-white no-underline shadow-[0_6px_16px_rgba(31,77,54,.25)]"
      >
        <Icon name="plus" size={22} />
        {t("recipes.empty.button")}
      </Link>
    </div>
  );
}
