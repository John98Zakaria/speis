import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./support";

/** A one-page PDF whose text is a REWE receipt with these item lines. */
function receiptPdf(...items: string[]): Buffer {
  const lines = ["EUR", ...items, "-".repeat(20), "SUMME EUR 0,00"];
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

test("a REWE receipt fills the sheet one line after the other", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const sheet = page.getByRole("region", { name: "Gescannt" });

  await page.getByLabel("Kassenbon einlesen").setInputFiles({
    name: "ebon.pdf",
    mimeType: "application/pdf",
    buffer: receiptPdf(
      "H-MILCH MINUS L     3,78 B",
      "     2 Stk x    1,89",
      "PFAND 0,25 EURO     0,25 B *",
      "SCHLAGSAHNE         0,99 B",
    ),
  });

  await expect(sheet.getByText("H-MILCH MINUS L")).toBeVisible();
  await expect(sheet.getByText("H-Milch", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Noch 1 vom Bon")).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Anzahl" }).getByText("2")).toBeVisible();
  await sheet.getByRole("button", { name: "Hinzufügen & weiter" }).click();

  await expect(sheet.getByText("SCHLAGSAHNE")).toBeVisible();
  await expect(sheet.getByText("Sahne", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Hinzufügen & weiter" }).click();

  await expect(page.getByRole("button", { name: "3 hinzugefügt" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^H-Milch ×2/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Sahne/ })).toBeVisible();
});

const MILK_AND_CREAM = receiptPdf("H-MILCH MINUS L     1,89 B", "SCHLAGSAHNE         0,99 B");

function upload(page: Page, name: string, buffer: Buffer) {
  return page.getByLabel("Kassenbon einlesen").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer,
  });
}

test("closing the screen leaves out a receipt line nobody added", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const sheet = page.getByRole("region", { name: "Gescannt" });

  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  await sheet.getByRole("button", { name: "Hinzufügen & weiter" }).click();
  await expect(sheet.getByText("SCHLAGSAHNE")).toBeVisible();
  await page.getByRole("button", { name: "Auspacken beenden" }).click();

  await expect(page.getByRole("link", { name: /^H-Milch/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sahne/ })).toBeHidden();
});

test("a file over 2 MB is too large for a receipt", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();

  await upload(
    page,
    "big.pdf",
    Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(2 * 1024 * 1024)]),
  );

  await expect(page.getByText("Die Datei ist zu groß für einen Kassenbon.")).toBeVisible();
});

test("a second receipt waits for the first, and closes a picker opened for the old line", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const sheet = page.getByRole("region", { name: "Gescannt" });
  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  await expect(sheet.getByText("H-MILCH MINUS L")).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/receipts", async (route) => {
    await held;
    await route.continue();
  });
  await upload(page, "second.pdf", receiptPdf("BUTTER              1,99 B"));
  await expect(page.getByLabel("Kassenbon einlesen")).toBeDisabled();
  await sheet.getByRole("button", { name: "Nicht das?" }).click();
  const picker = page.getByRole("dialog", { name: "Anderes Lebensmittel wählen" });
  await expect(picker).toBeVisible();

  release();

  await expect(picker).toBeHidden();
  await expect(sheet.getByText("BUTTER", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Kassenbon einlesen")).toBeEnabled();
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
  await signIn(page);
  await page.getByRole("link", { name: "Auspacken oder scannen" }).click();
  const sheet = page.getByRole("region", { name: "Gescannt" });

  const answered = page.waitForResponse("**/receipts");
  await upload(page, "ebon.pdf", MILK_AND_CREAM);
  await answered;
  release();

  await expect(sheet.getByText("H-MILCH MINUS L")).toBeVisible();
  await expect(sheet.getByText("H-Milch", { exact: true })).toBeVisible();
});
