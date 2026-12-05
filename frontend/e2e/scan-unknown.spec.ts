import { expect, test } from "@playwright/test";
import { fakeCamera } from "./camera";
import { signIn } from "./support";

const UNKNOWN = "4001234567891";

test.use({ launchOptions: fakeCamera(UNKNOWN) });

test("a package nobody scanned yet asks for the food once, then knows it", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();

  const sheet = page.getByRole("region", { name: "Gescannt" });
  await expect(sheet.getByText("Unbekannter Barcode")).toBeVisible({ timeout: 20_000 });
  await sheet.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const search = page.getByRole("dialog", { name: "Welches Lebensmittel ist das?" });
  await search.getByRole("searchbox").fill("Joghurt");
  await search.getByRole("button", { name: /^Joghurt/ }).click();
  await sheet.getByRole("button", { name: "Hinzufügen & weiter" }).click();
  await expect(page.getByRole("button", { name: /hinzugefügt$/ })).toBeVisible();

  await page.getByRole("button", { name: "Fertig ausgepackt" }).click();
  await expect(page.getByText("Joghurt", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const list = page.getByRole("region", { name: "In diesem Einkauf gescannt" });
  await expect(list.getByRole("button", { name: /^Joghurt .*gerade eben/ })).toBeVisible({
    timeout: 20_000,
  });
});
