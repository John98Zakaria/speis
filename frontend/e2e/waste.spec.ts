import { expect, test } from "@playwright/test";
import { foodId, sendCommands, signIn } from "./support";

const dateIn = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE");

test("the waste log counts this month against the last and names what gets thrown away", async ({
  page,
}) => {
  const householdId = await signIn(page);
  const fridge = await page.evaluate(async (id) => {
    const detail = await (await fetch(`/api/households/${id}`)).json();
    return detail.locations.find((l: { kind: string }) => l.kind === "fridge").id;
  }, householdId);
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
  lastMonth.setDate(lastMonth.getDate() - 3);
  const bought = new Date(lastMonth.getTime() - 4 * 86_400_000).toISOString();
  const milk = await foodId(page, householdId, "Milch");
  const yogurt = await foodId(page, householdId, "Joghurt");
  const lot = (food_id: string) => ({ food_id, location_id: fridge, expires_on: dateIn(30) });
  const add = (food_id: string, units: number) => ({
    type: "add",
    occurred_at: bought,
    ...lot(food_id),
    date_kind: "best_before",
    units,
  });
  await sendCommands(page, householdId, [add(milk, 6), add(yogurt, 2)]);
  await sendCommands(page, householdId, [
    ...[1, 2, 3].map(() => ({
      type: "discard",
      occurred_at: lastMonth.toISOString(),
      lot: lot(milk),
    })),
    { type: "discard", lot: lot(milk) },
    { type: "discard", lot: lot(yogurt), units: 1 },
    { type: "use_up", lot: lot(yogurt) },
  ]);

  await page.goto(`/h/${householdId}/settings`);
  await page.getByRole("link", { name: /^Weg.?geworfen$/ }).click();
  await expect(page.getByRole("heading", { name: /^Weg.?geworfen$/ })).toBeVisible();
  await expect(page.getByText("1 gegessen, 2 weggeworfen")).toBeVisible();
  await expect(page.getByText(/^1 weniger als im \S+\. Gut gemacht\.$/)).toBeVisible();
  const top = page.locator("section", { hasText: "Am häufigsten weggeworfen" });
  await expect(top.getByText("Meist 4 Tage nach dem Einkauf")).toBeVisible();
  await expect(top.getByText("4-mal")).toBeVisible();
  await expect(top.getByText("Joghurt")).toBeVisible();

  await page.getByRole("group", { name: "Monat" }).getByRole("button").first().click();
  await expect(page.getByText("0 gegessen, 3 weggeworfen")).toBeVisible();
});
