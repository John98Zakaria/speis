import { expect, test } from "@playwright/test";
import { day, foodId, fridge, sendCommands, signIn, swipeLeft } from "./support";

const SHOTS = process.env.E2E_SHOTS;

test("cream kept at four goes on the list for what is missing", async ({ page }) => {
  const householdId = await signIn(page);
  const cream = await foodId(page, householdId, "Sahne");
  await sendCommands(page, householdId, [
    {
      type: "add",
      food_id: cream,
      location_id: await fridge(page, householdId),
      expires_on: day(2),
      date_kind: "best_before",
      units: 4,
    },
  ]);

  await page.goto(`/h/${householdId}/food/${cream}`);
  await expect(page.getByRole("switch", { name: "Immer im Haus" })).toBeChecked();
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "Eins mehr im Haus" }).click();
  }
  await expect(
    page.getByText("Kommt auf die Einkaufsliste, wenn weniger als 4 da sind."),
  ).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/min-quantity.png` });

  await page.goto(`/h/${householdId}`);
  await swipeLeft(page, "Sahne");
  await page.getByRole("button", { name: "Gegessen" }).click();
  await expect(page.getByText("Sahne gegessen, steht jetzt auf der Einkaufsliste")).toBeVisible();
  await swipeLeft(page, "Sahne");
  await page.getByRole("button", { name: "Gegessen" }).click();
  await expect(page.getByText("Sahne gegessen", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Einkaufen" }).click();
  await expect(page.getByRole("checkbox", { name: "Sahne×2 von selbst" })).toBeVisible();
});
