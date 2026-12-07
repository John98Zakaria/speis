import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test("the shopping list suggests foods while typing", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Einkaufen" }).click();

  const field = page.getByRole("combobox", { name: "Etwas hinzufügen" });
  const suggestions = page.getByRole("listbox", { name: "Vorschläge" });

  // A tap on a suggestion puts that food on the list and leaves the field ready for the next.
  await field.fill("zwieb");
  await suggestions.getByRole("option", { name: /^Zwiebeln/ }).click();
  await expect(page.getByRole("checkbox", { name: /Zwiebeln/ })).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(suggestions).toBeHidden();

  // A food already on the list says so.
  await field.fill("zwi");
  await expect(
    suggestions.getByRole("option", { name: /Zwiebeln.*Steht schon drauf/ }),
  ).toBeVisible();

  // Escape hides the suggestions, and typing brings them back.
  await field.press("Escape");
  await expect(suggestions).toBeHidden();
  await field.fill("milch");
  // A name that starts with the text comes first, then one with a word that does.
  await expect(suggestions.getByRole("option").nth(0)).toHaveText(/Milch$/);
  await expect(suggestions.getByRole("option").nth(1)).toHaveText(/H-Milch$/);

  // With the keyboard: the arrow picks a suggestion, Enter adds it.
  await field.press("ArrowDown");
  await field.press("ArrowDown");
  await expect(suggestions.getByRole("option", { name: /H-Milch/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await field.press("Enter");
  await expect(page.getByRole("checkbox", { name: /H-Milch/ })).toBeVisible();

  // Text that names no food exactly can still go on the list as written.
  await field.fill("Milch vom Bauern");
  await expect(
    suggestions.getByRole("option", { name: "„Milch vom Bauern“ so notieren" }),
  ).toBeVisible();
  await field.press("Enter");
  await expect(page.getByRole("checkbox", { name: /Milch vom Bauern/ })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Milch$/ })).toBeHidden();
});
