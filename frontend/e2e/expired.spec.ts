import { expect, test } from "@playwright/test";
import { day, foodId, fridge, sendCommands, signIn } from "./support";

test("food past its date asks what happened, one item at a time", async ({ page }) => {
  const householdId = await signIn(page);
  const location = await fridge(page, householdId);
  const add = async (name: string, days: number, dateKind: string) => ({
    type: "add",
    food_id: await foodId(page, householdId, name),
    location_id: location,
    expires_on: day(days),
    date_kind: dateKind,
    units: 1,
  });
  await sendCommands(page, householdId, [
    await add("Joghurt", -1, "best_before"),
    await add("Hähnchenbrust", -2, "use_by"),
    await add("Hackfleisch", -10, "use_by"),
    await add("Milch", 4, "best_before"),
  ]);
  await page.reload();

  const sheet = page.getByRole("dialog", { name: "Datum vorbei" });
  await expect(
    sheet.getByRole("heading", { name: "Was ist aus Hähnchenbrust geworden?" }),
  ).toBeVisible();
  await expect(sheet.getByText("1 von 2 zu klären")).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Noch gut/ })).toBeHidden();
  await sheet.getByRole("button", { name: /^Weg.?geworfen$/ }).click();

  await expect(sheet.getByRole("heading", { name: "Was ist aus Joghurt geworden?" })).toBeVisible();
  await expect(sheet.getByText("2 von 2 zu klären")).toBeVisible();
  await sheet.getByRole("button", { name: /Noch gut/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Joghurt: wir fragen in 2 Tagen nochmal")).toBeVisible();

  await page.getByRole("link", { name: "Vorrat" }).click();
  await expect(page.getByText("Milch", { exact: true })).toBeVisible();
  await expect(page.getByText("Joghurt", { exact: true })).toBeVisible();
  await expect(page.getByText("Hähnchenbrust", { exact: true })).toBeHidden();
  await expect(page.getByText("Hackfleisch", { exact: true })).toBeHidden();
});

test("ask me later keeps the prompt away for the rest of the day", async ({ page }) => {
  const householdId = await signIn(page);
  const location = await fridge(page, householdId);
  await sendCommands(page, householdId, [
    {
      type: "add",
      food_id: await foodId(page, householdId, "Joghurt"),
      location_id: location,
      expires_on: day(-1),
      date_kind: "best_before",
      units: 1,
    },
  ]);
  await page.reload();
  const sheet = page.getByRole("dialog", { name: "Datum vorbei" });
  await sheet.getByRole("button", { name: "Später fragen" }).click();
  await expect(sheet).toBeHidden();
  await page.reload();
  await expect(page.getByText("Joghurt", { exact: true })).toBeVisible();
  await expect(sheet).toBeHidden();
});
