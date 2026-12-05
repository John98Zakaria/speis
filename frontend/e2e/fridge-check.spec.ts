import { expect, test } from "@playwright/test";
import { foodId, sendCommands, signIn } from "./support";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const dateIn = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE");

test("items nobody confirmed for weeks are unsure; a check sorts them out", async ({ page }) => {
  const householdId = await signIn(page);
  const fridge = await page.evaluate(async (id) => {
    const detail = await (await fetch(`/api/households/${id}`)).json();
    return detail.locations.find((l: { kind: string }) => l.kind === "fridge").id;
  }, householdId);
  const add = async (name: string, ago: number) => ({
    type: "add",
    occurred_at: daysAgo(ago),
    food_id: await foodId(page, householdId, name),
    location_id: fridge,
    expires_on: dateIn(20),
    date_kind: "best_before",
    units: 1,
  });
  await sendCommands(page, householdId, [
    await add("Paprika", 25),
    await add("Frischkäse", 24),
    await add("Milch", 0),
  ]);

  await page.getByRole("link", { name: "Vorrat" }).click();
  await page.getByRole("link", { name: /2 Sachen, bei denen wir unsicher sind/ }).click();
  await expect(page.getByRole("heading", { name: "Paprika" })).toBeVisible();
  await page.getByRole("button", { name: "Weg", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Frischkäse" })).toBeVisible();
  await page.getByRole("button", { name: "Weg", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Kühlschrank ist aktuell" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Die 2, die weg waren" })).toBeVisible();
  const paprika = page.getByRole("group", { name: "Was ist mit Paprika passiert" });
  await paprika.getByRole("button", { name: /^Weg.?geworfen$/ }).click();
  await expect(paprika.getByRole("button", { name: /^Weg.?geworfen$/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("link", { name: "Zurück zu Bald essen" }).click();

  await page.getByRole("link", { name: "Vorrat" }).click();
  await expect(page.getByText("Milch", { exact: true })).toBeVisible();
  await expect(page.getByText("Paprika", { exact: true })).toBeHidden();
  await expect(page.getByText(/unsicher sind/)).toBeHidden();
});
