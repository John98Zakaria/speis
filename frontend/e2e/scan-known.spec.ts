import { expect, test } from "@playwright/test";
import { fakeCamera } from "./camera";
import { foodId, sendCommands, signIn } from "./support";

const LINKED = "4006381333931";

test.use({ launchOptions: fakeCamera(LINKED) });

test("a package the household scanned before goes straight to the sheet with its food", async ({
  page,
}) => {
  const householdId = await signIn(page);
  const milk = await foodId(page, householdId, "Milch");
  await sendCommands(page, householdId, [{ type: "link_barcode", barcode: LINKED, food_id: milk }]);

  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();

  const sheet = page.getByRole("region", { name: "Gescannt" });
  await expect(sheet.getByText("Milch", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByRole("button", { name: "Nicht das?" })).toBeVisible();
  await expect(page.getByText("Unbekannter Barcode")).toBeHidden();
  await sheet.getByRole("button", { name: "Hinzufügen & weiter" }).click();
  await expect(page.getByRole("button", { name: /hinzugefügt$/ })).toBeVisible();
});
