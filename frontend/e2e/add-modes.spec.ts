import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test("quick add takes loose items in one go, with estimated dates", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  await page
    .getByRole("group", { name: "Wie hinzufügen" })
    .getByRole("button", { name: "Ohne Code" })
    .click();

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

test("a cooked dish is counted in portions, is use by and remembered for next time", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  await page
    .getByRole("group", { name: "Wie hinzufügen" })
    .getByRole("button", { name: "Gekocht" })
    .click();

  const cooked = page.getByRole("region", { name: "Selbst gekocht" });
  await cooked.getByLabel("Was ist es?").fill("Linsensuppe");
  await cooked.getByRole("button", { name: "Eine Portion mehr" }).click();
  await expect(cooked.getByText("~ 3 Tage, zu verbrauchen")).toBeVisible();
  await cooked.getByRole("button", { name: "Hinzufügen", exact: true }).click();

  await expect(page.getByText("Linsensuppe hinzugefügt")).toBeVisible();
  const list = page.getByRole("region", { name: "In diesem Einkauf gescannt" });
  await expect(list.getByRole("button", { name: /^Selbst gemacht Linsensuppe ×3/ })).toBeVisible();
  await expect(list.getByRole("img", { name: "Selbst gemacht" })).toBeVisible();

  await page
    .getByRole("group", { name: "Wie hinzufügen" })
    .getByRole("button", { name: "Gekocht" })
    .click();
  await expect(
    cooked
      .getByRole("group", { name: "Zuletzt gekocht" })
      .getByRole("button", { name: "Linsensuppe" }),
  ).toBeVisible();
});

test("the wrong suggestion can become a new food of its own", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  await page.getByRole("group", { name: "Häufig" }).getByRole("button", { name: "Brot" }).click();
  await page.getByRole("button", { name: "Nicht das?" }).click();

  await page
    .getByRole("dialog", { name: "Anderes Lebensmittel wählen" })
    .getByRole("button", { name: "Neues Lebensmittel" })
    .click();
  const product = page.getByRole("region", { name: "Neues Produkt" });
  await product.getByLabel("Name").fill("Semmelknödel");
  await product.getByRole("button", { name: "Vorrat", exact: true }).click();
  await product.getByRole("button", { name: "Hinzufügen & weiter" }).click();

  const list = page.getByRole("region", { name: "In diesem Einkauf gescannt" });
  await expect(list.getByRole("button", { name: /^Semmelknödel / })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Brot / })).toBeHidden();
});
