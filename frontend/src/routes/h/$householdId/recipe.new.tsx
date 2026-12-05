import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { newId } from "../../../data/commands";
import { RecipeForm } from "../../../recipes/RecipeForm";

export const Route = createFileRoute("/h/$householdId/recipe/new")({
  component: NewRecipe,
});

function NewRecipe() {
  const { householdId } = Route.useParams();
  const [recipeId] = useState(newId);
  return <RecipeForm householdId={householdId} recipeId={recipeId} recipe={null} />;
}
