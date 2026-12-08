import { expect, type Page, test } from "@playwright/test";
import { receiptPdf, signIn } from "./support";

/** A forwarded eBon mail as Cloudflare Email Routing hands it on: its results field first. */
function ebonMail(from: string, ...items: string[]): string {
  const domain = from.split("@")[1];
  const boundary = "speis-e2e";
  return [
    `Authentication-Results: mx.cloudflare.net; dkim=pass header.d=${domain}; dmarc=pass header.from=${domain}`,
    `From: ${from}`,
    "Subject: WG: Dein REWE eBon",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Weitergeleitet.",
    `--${boundary}`,
    'Content-Type: application/pdf; name="eBon.pdf"',
    "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="eBon.pdf"',
    "",
    receiptPdf(...items).toString("base64"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/** Sends an eBon to the household's address the way the mail worker does. */
async function forward(page: Page, householdId: string, ...items: string[]) {
  const { email, address } = await page.evaluate(async (id) => {
    const me = await (await fetch("/api/me")).json();
    const mail = await (await fetch(`/api/households/${id}/receipt-address`)).json();
    return { email: me.email as string, address: mail.address as string };
  }, householdId);
  const response = await page.request.post("/api/inbound/receipts", {
    headers: {
      authorization: `Bearer ${process.env.EMAIL_INGEST_SECRET}`,
      "x-speis-to": address,
      "x-speis-from": email,
    },
    data: ebonMail(email, ...items),
  });
  expect(response.status()).toBe(204);
}

test("a forwarded eBon waits on Eat soon until someone reviews it", async ({ page }) => {
  const householdId = await signIn(page);
  const card = page.getByRole("article", { name: "REWE-Kassenbon" });

  await forward(page, householdId, "H-MILCH MINUS L     1,89 B");
  await page.reload();
  await expect(card.getByText("heute angekommen · 1 Artikel")).toBeVisible();

  await forward(page, householdId, "H-MILCH MINUS L     1,89 B", "SCHLAGSAHNE    0,99 B");
  await page.reload();
  await expect(card).toHaveCount(2);
  await page.getByRole("button", { name: "2 Kassenbons warten Einklappen" }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await expect(card).toBeHidden();
  await page.getByRole("button", { name: "2 Kassenbons warten Aufklappen" }).click();
  await expect(card).toHaveCount(2);
  await card.filter({ hasText: "1 Artikel" }).getByRole("button", { name: "Wegwerfen" }).click();
  await expect(card).toHaveCount(1);

  await card.getByRole("button", { name: "Ansehen" }).click();
  const list = page.getByRole("region", { name: "Kassenbon" });
  await expect(list.getByText("2 Zeilen")).toBeVisible();
  await list.getByRole("button", { name: "2 hinzufügen" }).click();

  await expect(page.getByRole("button", { name: "2 hinzugefügt" })).toBeVisible();
  await expect(card).toBeHidden();
  await page.goto(`/h/${householdId}`);
  await expect(page.getByText("H-Milch")).toBeVisible();
  await expect(card).toBeHidden();
});
