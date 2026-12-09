import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test("after the first item, quick add takes loose items in one go, with estimated dates", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  await page.getByRole("group", { name: "Häufig" }).getByRole("button", { name: "Milch" }).click();
  await page.getByRole("button", { name: "Hinzufügen & weiter" }).click();
  await page.getByRole("button", { name: "Schnell hinzufügen" }).click();

  const quick = page.getByRole("region", { name: "Schnell hinzufügen" });
  await quick.getByRole("button", { name: /^Tomaten/ }).click();
  await quick.getByRole("button", { name: /^Tomaten/ }).click();
  await quick.getByRole("button", { name: /^Gurke/ }).click();
  await expect(quick.getByText("3 Teile gewählt")).toBeVisible();
  await quick.getByRole("button", { name: "Ein Tomaten weniger" }).click();
  await quick.getByRole("button", { name: /^Tomaten/ }).click();
  await quick.getByRole("button", { name: "In den Vorrat" }).click();

  await expect(page.getByText("3 Teile dazu")).toBeVisible();
  const list = page.getByRole("region", { name: "In diesem Einkauf gescannt" });
  await expect(list.getByRole("button", { name: /^Tomaten ×2 ~/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Gurke ~/ })).toBeVisible();
});

test("the wrong suggestion can become a new food of its own", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  await page.getByRole("group", { name: "Häufig" }).getByRole("button", { name: "Brot" }).click();
  await page.getByRole("button", { name: "Nicht das?" }).click();

  const other = page.getByRole("region", { name: "Anderes Lebensmittel wählen" });
  await expect(other.getByRole("button", { name: /als neues Lebensmittel/ })).toHaveCount(0);
  await other.getByRole("searchbox").fill("Semmelknödel");
  await other.getByRole("button", { name: "„Semmelknödel“ als neues Lebensmittel" }).click();
  const product = page.getByRole("region", { name: "Neues Produkt" });
  await product.getByLabel("Name").fill("Semmelknödel");
  await product.getByRole("button", { name: "Vorrat", exact: true }).click();
  await product.getByRole("button", { name: "Hinzufügen & weiter" }).click();

  const list = page.getByRole("region", { name: "In diesem Einkauf gescannt" });
  await expect(list.getByRole("button", { name: /^Semmelknödel / })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Brot / })).toBeHidden();
});

test("the add screen opens without the camera, and dragging the grab bar down shows it", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const video = page.locator("video");
  const scan = page.getByRole("button", { name: "Barcode", exact: true });
  await expect(page.getByRole("group", { name: "Häufig" })).toBeVisible();
  await expect(video).toHaveCount(0);
  await expect(scan).toHaveAttribute("aria-pressed", "false");

  const handle = await page.getByRole("button", { name: "Kamera zeigen" }).boundingBox();
  if (!handle) throw new Error("no grab bar");
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 5 });
  await page.mouse.up();
  await expect(video).toHaveCount(1);
  await expect(scan).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Kamera ausblenden" }).click();
  await expect(video).toHaveCount(0);
  await expect(scan).toHaveAttribute("aria-pressed", "false");
});

test("searching puts the camera away and slides the dock down", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const video = page.locator("video");
  const scan = page.getByRole("button", { name: "Barcode", exact: true });
  const dock = page.getByRole("button", { name: "Bon-Foto" });
  await scan.click();
  await expect(video).toHaveCount(1);

  const search = page.getByRole("searchbox", { name: "Lebensmittel suchen" });
  await search.click();
  await expect(video).toHaveCount(0);
  await expect(dock).not.toBeInViewport();
  await expect(page.getByRole("group", { name: "Häufig" })).toBeVisible();
  await expect(page.getByRole("button", { name: /als neues Lebensmittel/ })).toHaveCount(0);

  await search.fill("Milc");
  await expect(page.getByRole("group", { name: "Häufig" })).toBeHidden();
  await expect(page.getByRole("button", { name: /^Milch/ }).first()).toBeVisible();

  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(page.getByRole("group", { name: "Häufig" })).toBeVisible();
  await expect(scan).toHaveAttribute("aria-pressed", "false");
  await expect(dock).toBeInViewport();
});

test("Cancel leaves the search and brings back the page", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const search = page.getByRole("searchbox", { name: "Lebensmittel suchen" });
  const cancel = page.getByRole("button", { name: "Abbrechen" });
  await expect(cancel).toHaveCount(0);

  await search.fill("Milc");
  await cancel.click();

  await expect(search).toHaveValue("");
  await expect(cancel).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Häufig" })).toBeVisible();
});
