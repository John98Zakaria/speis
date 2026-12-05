from uuid import UUID

from sqlalchemy import delete, func, insert, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from speis.db.models import Food, Recipe, RecipeIngredient
from speis.recipes.commands import DeleteRecipe, SaveRecipe
from speis.stock.commands import RejectReason


async def _owner(db: AsyncSession, recipe_id: UUID) -> UUID | None:
    return await db.scalar(select(Recipe.household_id).where(Recipe.id == recipe_id))


async def save_recipe(
    db: AsyncSession, household_id: UUID, command: SaveRecipe
) -> RejectReason | None:
    name = command.name.strip()
    food_ids = [ingredient.food_id for ingredient in command.ingredients]
    if not name or len(set(food_ids)) != len(food_ids):
        return "invalid_entry"
    if await _owner(db, command.recipe_id) not in (None, household_id):
        return "recipe_not_found"
    if food_ids:
        visible = await db.scalar(
            select(func.count())
            .select_from(Food)
            .where(
                Food.id.in_(food_ids),
                or_(Food.household_id.is_(None), Food.household_id == household_id),
            )
        )
        if visible != len(food_ids):
            return "food_not_found"
    values = {
        "name": name,
        "servings": command.servings,
        "steps": command.steps.strip(),
        "updated_at": command.occurred_at,
    }
    await db.execute(
        pg_insert(Recipe)
        .values(
            id=command.recipe_id,
            household_id=household_id,
            created_at=command.occurred_at,
            **values,
        )
        .on_conflict_do_update(index_elements=[Recipe.id], set_=values)
    )
    await db.execute(
        delete(RecipeIngredient).where(RecipeIngredient.recipe_id == command.recipe_id)
    )
    if command.ingredients:
        await db.execute(
            insert(RecipeIngredient),
            [
                {
                    "recipe_id": command.recipe_id,
                    "position": position,
                    "food_id": ingredient.food_id,
                    "amount": ingredient.amount.strip(),
                    "staple": ingredient.staple,
                }
                for position, ingredient in enumerate(command.ingredients)
            ],
        )
    return None


async def delete_recipe(
    db: AsyncSession, household_id: UUID, command: DeleteRecipe
) -> RejectReason | None:
    if await _owner(db, command.recipe_id) not in (None, household_id):
        return "recipe_not_found"
    await db.execute(
        delete(Recipe).where(Recipe.id == command.recipe_id, Recipe.household_id == household_id)
    )
    return None
