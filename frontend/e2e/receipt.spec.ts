import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./support";

/** A redacted photo of a paper Aldi receipt with 35 lines, two of them printed twice. */
const ALDI_PHOTO = readFileSync(
  new URL("../../backend/tests/receipts/corpus/aldi-sued/1.jpg", import.meta.url),
);

/** A one-page PDF whose text is a REWE receipt with these item lines. */
function receiptPdf(...items: string[]): Buffer {
  return textPdf("REWE Markt GmbH", "EUR", ...items, "-".repeat(20), "SUMME EUR 0,00");
}

/** A one-page PDF with one line of text for each of these. */
function textPdf(...lines: string[]): Buffer {
  const stream = `BT /F1 9 Tf 11 TL 20 800 Td ${lines.map((line) => `(${line}) '`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 842] /Contents 4 0 R" +
      " /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

function upload(page: Page, name: string, buffer: Buffer) {
  return page.getByLabel("Kassenbon einlesen").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer,
  });
}

async function openAdd(page: Page) {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
}

const SCANNED = "In diesem Einkauf gescannt";

const MILK_AND_CREAM = receiptPdf("H-MILCH MINUS L     1,89 B", "SCHLAGSAHNE         0,99 B");

test("a REWE receipt opens as a list and adds its checked lines", async ({ page }) => {
  await openAdd(page);

  await upload(
    page,
    "ebon.pdf",
    receiptPdf(
      "H-MILCH MINUS L     3,78 B",
      "     2 Stk x    1,89",
      "PFAND 0,25 EURO     0,25 B *",
      "SCHLAGSAHNE         0,99 B",
      "XQZJ VWKY           1,00 B",
    ),
  );

  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByText("3 Zeilen")).toBeVisible();
  await expect(list.getByText("PFAND")).toBeHidden();
  const milk = list.getByRole("checkbox", { name: "H-Milch · H-MILCH MINUS L" });
  await expect(milk).toBeChecked();
  await expect(list.getByText("H-Milch ×2")).toBeVisible();
  await expect(list.getByRole("checkbox", { name: "Sahne · SCHLAGSAHNE" })).toBeChecked();
  await expect(list.getByRole("img", { name: "Geraten, bitte prüfen" }).first()).toBeVisible();
  await expect(list.getByText("XQZJ VWKY")).toBeVisible();
  await expect(page.getByRole("region", { name: SCANNED })).toBeHidden();

  await list.getByRole("button", { name: "3 hinzufügen" }).click();

  await expect(list).toBeHidden();
  await expect(page.getByRole("button", { name: "3 hinzugefügt" })).toBeVisible();
  const scanned = page.getByRole("region", { name: SCANNED });
  await expect(scanned.getByRole("button", { name: /^H-Milch ×2 ~ / })).toBeVisible();
  await expect(scanned.getByRole("button", { name: /^Sahne ~ / })).toBeVisible();
  await page.getByRole("button", { name: "Fertig ausgepackt" }).click();
  await expect(page.getByRole("link", { name: /^H-Milch/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sahne/ })).toBeVisible();
});

test("the add screen names the stores whose receipts it reads", async ({ page }) => {
  await openAdd(page);

  const stores = page.getByRole("list", { name: "Kassenbons von" });
  await expect(stores.getByRole("img", { name: "REWE" })).toBeVisible();
  await expect(stores.getByRole("img", { name: "Kaufland" })).toBeVisible();
  await expect(stores.getByText("EDEKA")).toBeVisible();
  await expect(page.getByLabel("Kassenbon einlesen")).toHaveAccessibleDescription(
    "Den digitalen eBon als PDF, einen Bon von Aldi oder REWE als Foto, den Bon in der EDEKA-App als Screenshots.",
  );
  await expect(page.getByLabel("Foto oder Screenshots vom Bon")).toHaveAccessibleDescription(
    "Den digitalen eBon als PDF, einen Bon von Aldi oder REWE als Foto, den Bon in der EDEKA-App als Screenshots.",
  );
});

test("a Kaufland receipt opens as a list with its counts", async ({ page }) => {
  await openAdd(page);

  await upload(
    page,
    "kaufland.pdf",
    textPdf(
      "Kaufland",
      "Preis EUR",
      "Milch 3,5%                        1,19 B",
      "Schlagsahne",
      "  2 * 0,99                        1,98 B",
      "Pfandartikel                      0,25 B",
      "Summe                             3,42",
    ),
  );

  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByText("2 Zeilen")).toBeVisible();
  await expect(list.getByText("PFANDARTIKEL")).toBeHidden();
  await expect(list.getByRole("checkbox", { name: "Milch · MILCH 3,5%" })).toBeChecked();
  await expect(list.getByText("Sahne ×2")).toBeVisible();
});

test("a receipt from another store names the stores it reads", async ({ page }) => {
  await openAdd(page);

  await upload(page, "lidl.pdf", textPdf("LIDL", "Milch 1,19 A", "zu zahlen 1,19"));

  await expect(
    page.getByText("Speis liest Kassenbons von Kaufland, REWE und EDEKA."),
  ).toBeVisible();
});

test("a PDF without text is named a scan, not another store", async ({ page }) => {
  await openAdd(page);

  await upload(page, "scan.pdf", textPdf());

  await expect(
    page.getByText(
      "Das sieht nach einem Scan aus. Speis liest den digitalen eBon als PDF, einen Bon von Aldi oder REWE als Foto und den Bon in der EDEKA-App als Screenshots.",
    ),
  ).toBeVisible();
});

test("a line nobody knows is named once on New product", async ({ page }) => {
  await openAdd(page);
  await upload(page, "ebon.pdf", receiptPdf("XQZJ VWKY           1,00 B"));
  const list = page.getByRole("region", { name: "Kassenbon" });
  const product = page.getByRole("region", { name: "Neues Produkt" });
  const picker = page.getByRole("dialog", { name: "Welches Lebensmittel ist das?" });

  await list.getByRole("button", { name: /^XQZJ VWKY/ }).click();
  await picker.getByRole("button", { name: "„XQZJ VWKY“ als neues Lebensmittel" }).click();
  await expect(product.getByLabel("Name")).toHaveValue("XQZJ VWKY");
  await product.getByRole("button", { name: "Zurück zum Kassenbon" }).click();
  await expect(list.getByText("Braucht ein Lebensmittel")).toBeVisible();

  await list.getByRole("button", { name: /^XQZJ VWKY/ }).click();
  await picker.getByRole("button", { name: "„XQZJ VWKY“ als neues Lebensmittel" }).click();
  await product.getByLabel("Name").fill("Bio Feldsalat");
  await product.getByRole("button", { name: "Gemüse" }).click();
  await product.getByRole("button", { name: "Hinzufügen & weiter" }).click();

  await expect(product).toBeHidden();
  await expect(list.getByRole("checkbox", { name: "Bio Feldsalat · XQZJ VWKY" })).toBeChecked();
  await list.getByRole("button", { name: "1 hinzufügen" }).click();
  await expect(
    page
      .getByRole("region", { name: SCANNED })
      .getByRole("button", { name: /^Bio Feldsalat ~ 4 Tage · Kühlschrank/ }),
  ).toBeVisible();
});

test("a row's form changes that line, and an unchecked line stays out", async ({ page }) => {
  await openAdd(page);
  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  const list = page.getByRole("region", { name: "Kassenbon" });

  await list.getByRole("button", { name: /^H-Milch/ }).click();
  const form = page.getByRole("dialog", { name: "H-MILCH MINUS L" });
  await form.getByRole("button", { name: "Eins mehr" }).click();
  await form.getByRole("button", { name: "Fertig" }).click();
  await list.getByRole("checkbox", { name: "Sahne · SCHLAGSAHNE" }).uncheck();
  await list.getByRole("button", { name: "2 hinzufügen" }).click();

  await expect(page.getByRole("button", { name: "2 hinzugefügt" })).toBeVisible();
  await page.getByRole("button", { name: "Fertig ausgepackt" }).click();
  await expect(page.getByRole("link", { name: /^H-Milch/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sahne/ })).toBeHidden();
});

test("closing the list adds nothing", async ({ page }) => {
  await openAdd(page);
  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  const list = page.getByRole("region", { name: "Kassenbon" });

  await list.getByRole("button", { name: "Kassenbon schließen" }).click();

  await expect(list).toBeHidden();
  await expect(page.getByRole("button", { name: /hinzugefügt/ })).toBeHidden();
  await page.getByRole("button", { name: "Auspacken beenden" }).click();
  await expect(page.getByRole("link", { name: /^H-Milch/ })).toBeHidden();
});

test("a line marked as not food is not food on the next receipt", async ({ page }) => {
  await openAdd(page);
  const bag = receiptPdf("XQZJ TRAGETASCHE    0,20 B", "SCHLAGSAHNE         0,99 B");
  await upload(page, "ebon.pdf", bag);
  const list = page.getByRole("region", { name: "Kassenbon" });

  await list
    .getByRole("listitem")
    .filter({ hasText: "XQZJ TRAGETASCHE" })
    .getByRole("button", { name: "Kein Lebensmittel" })
    .click();
  await expect(list.getByRole("button", { name: "Kein Lebensmittel · 1" })).toBeVisible();

  // The link is still on its way when the next receipt is read. A read that went out before the
  // link arrived would answer without it once the link has left the outbox.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/commands", async (route) => {
    await held;
    await route.continue();
  });
  const linked = page.waitForResponse("**/commands");
  await page.route("**/receipts", async (route) => {
    const response = await route.fetch();
    release();
    await linked;
    await page.waitForTimeout(200);
    await route.fulfill({ response });
  });
  await list.getByRole("button", { name: "1 hinzufügen" }).click();
  await expect(page.getByRole("button", { name: "1 hinzugefügt" })).toBeVisible();

  await upload(page, "again.pdf", bag);
  setTimeout(release, 300);

  await expect(list.getByRole("button", { name: "1 hinzufügen" })).toBeVisible();
  await expect(list.getByText("XQZJ TRAGETASCHE")).toBeHidden();
  await list.getByRole("button", { name: "Kein Lebensmittel · 1" }).click();
  await list.getByRole("button", { name: "Ist ein Lebensmittel" }).click();
  await expect(list.getByText("Braucht ein Lebensmittel")).toBeVisible();
  await expect(list.getByText("XQZJ TRAGETASCHE")).toBeVisible();
});

test("a file over 2 MB is too large for a receipt", async ({ page }) => {
  await openAdd(page);

  await upload(
    page,
    "big.pdf",
    Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(2 * 1024 * 1024)]),
  );

  await expect(page.getByText("Die Datei ist zu groß für einen Kassenbon.")).toBeVisible();
});

test("a receipt read before the foods arrive still finds its foods", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/households\/[^/]+\/foods$/, async (route) => {
    await held;
    await route.continue();
  });
  await openAdd(page);

  const answered = page.waitForResponse("**/receipts");
  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  await expect(page.getByLabel("Kassenbon einlesen")).toBeDisabled();
  await answered;
  release();

  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByRole("checkbox", { name: "H-Milch · H-MILCH MINUS L" })).toBeChecked();
  await expect(list.getByRole("checkbox", { name: "Sahne · SCHLAGSAHNE" })).toBeChecked();
});

test("a receipt line takes a variety, and the next receipt remembers it", async ({ page }) => {
  await openAdd(page);
  const pudding = receiptPdf("PROTEINPUDD SCHOKO  1,49 B");
  await upload(page, "ebon.pdf", pudding);
  const list = page.getByRole("region", { name: "Kassenbon" });

  await list.getByRole("button", { name: /^Proteinpudding/ }).click();
  const form = page.getByRole("dialog", { name: "PROTEINPUDD SCHOKO" });
  await form.getByLabel("Sorte", { exact: true }).fill("Schoko");
  if (process.env.RECEIPT_VARIANT_SCREENSHOT) {
    await page.screenshot({ path: process.env.RECEIPT_VARIANT_SCREENSHOT });
  }
  await form.getByRole("button", { name: "Fertig" }).click();
  await expect(
    list.getByRole("checkbox", { name: "Proteinpudding · Schoko · PROTEINPUDD SCHOKO" }),
  ).toBeChecked();
  await list.getByRole("button", { name: "1 hinzufügen" }).click();
  await expect(
    page.getByRole("region", { name: SCANNED }).getByRole("button", {
      name: /^Proteinpudding · Schoko ~ /,
    }),
  ).toBeVisible();

  await upload(page, "again.pdf", pudding);
  await expect(
    list.getByRole("checkbox", { name: "Proteinpudding · Schoko · PROTEINPUDD SCHOKO" }),
  ).toBeChecked();
});

test("a receipt line suggests the variety it names", async ({ page }) => {
  await openAdd(page);
  await upload(page, "ebon.pdf", receiptPdf("ALMIGHURT ERD.      0,79 B"));
  const list = page.getByRole("region", { name: "Kassenbon" });

  await expect(
    list.getByRole("checkbox", { name: "Joghurt · Erdbeere · ALMIGHURT ERD." }),
  ).toBeChecked();
  await list.getByRole("button", { name: /^Joghurt · Erdbeere/ }).click();
  await expect(
    page.getByRole("dialog", { name: "ALMIGHURT ERD." }).getByLabel("Sorte", { exact: true }),
  ).toHaveValue("Erdbeere");
  if (process.env.RECEIPT_VARIANT_SCREENSHOT) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: process.env.RECEIPT_VARIANT_SCREENSHOT });
  }
});

function uploadPhoto(page: Page, ...buffers: Buffer[]) {
  return page
    .getByLabel("Foto oder Screenshots vom Bon")
    .setInputFiles(
      buffers.map((buffer, i) => ({ name: `bon-${i + 1}.jpg`, mimeType: "image/jpeg", buffer })),
    );
}

test("a photo of an Aldi receipt opens as a list of its items", async ({ page }) => {
  await openAdd(page);

  await uploadPhoto(page, ALDI_PHOTO);

  const reading = page.getByRole("status").filter({ hasText: "Foto wird gelesen" });
  await expect(reading).toBeVisible();
  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByText("33 Zeilen")).toBeVisible({ timeout: 30_000 });
  await expect(reading).toBeHidden();
  await expect(list.getByRole("status")).toBeHidden();
  await expect(
    list.getByRole("checkbox", { name: "Garnelen · Natur · GARNELEN ASC NATUR" }),
  ).toBeChecked();
  await expect(list.getByText("Garnelen · Natur ×2")).toBeVisible();
  await expect(list.getByRole("checkbox", { name: "Lachs · BIO LACHS 200G" })).toBeChecked();
  await expect(list.getByRole("button", { name: /^HERZHAFTE EDELSAL/ })).toBeVisible();
});

test("a photo with items it could not read says how many", async ({ page }) => {
  await page.route("**/receipts/photo", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), missing: { type: "items_missing", count: 2 } },
    });
  });
  await openAdd(page);

  await uploadPhoto(page, ALDI_PHOTO);

  await expect(
    page
      .getByRole("region", { name: "Kassenbon" })
      .getByRole("status")
      .getByText("2 Artikel auf dem Bon wurden nicht gelesen. Bitte prüfen."),
  ).toBeVisible({ timeout: 30_000 });
});

test("a photo of no receipt names the stores it reads from a photo", async ({ page }) => {
  await openAdd(page);

  // A white pixel.
  await uploadPhoto(
    page,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
      "base64",
    ),
  );

  // A failure is an alert, red with a warning sign, never the green check of a success.
  await expect(
    page
      .getByRole("alert")
      .getByText("Speis liest Fotos und Screenshots von Kassenbons von Aldi, REWE und EDEKA."),
  ).toBeVisible({
    timeout: 30_000,
  });
});

test("the screenshots of an EDEKA receipt open as one list that names what is missing", async ({
  page,
}) => {
  await openAdd(page);

  await uploadPhoto(
    page,
    ...[1, 2, 3, 4, 5].map((n) =>
      readFileSync(
        new URL(`../../backend/tests/receipts/corpus/edeka-c/${n}.jpg`, import.meta.url),
      ),
    ),
  );

  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByText("33 Zeilen")).toBeVisible({ timeout: 60_000 });
  await expect(
    list
      .getByRole("status")
      .getByText("Artikel für 1,29 € fehlen in den Screenshots. Bitte prüfen."),
  ).toBeVisible();
  if (process.env.EDEKA_SCREENSHOT) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: process.env.EDEKA_SCREENSHOT });
  }
});

test("a file that is not a photo is named so", async ({ page }) => {
  await openAdd(page);

  await uploadPhoto(page, Buffer.from("not a photo"));

  await expect(page.getByText("Das ist kein Foto.")).toBeVisible();
});
