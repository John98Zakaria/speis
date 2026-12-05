import { expect, type Page } from "@playwright/test";

export async function signIn(
  page: Page,
  name = `E2E ${crypto.randomUUID().slice(0, 8)}`,
): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("Dein Name").fill(name);
  await page.getByRole("button", { name: "Dev-Anmeldung" }).click();
  await expect(page).toHaveURL(/\/h\/[0-9a-f-]+$/);
  return new URL(page.url()).pathname.split("/")[2] as string;
}

/** Sends commands as the signed-in person, the way the app's outbox does. */
export async function sendCommands(page: Page, householdId: string, commands: object[]) {
  const results = await page.evaluate(
    async ({ householdId, commands }) => {
      const response = await fetch(`/api/households/${householdId}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          commands.map((c) => ({
            id: crypto.randomUUID(),
            occurred_at: new Date().toISOString(),
            ...c,
          })),
        ),
      });
      return response.json();
    },
    { householdId, commands },
  );
  expect(results).toEqual(commands.map(() => expect.objectContaining({ status: "applied" })));
}

export async function foodId(page: Page, householdId: string, name: string): Promise<string> {
  return page.evaluate(
    async ({ householdId, name }) => {
      const catalog = await (await fetch(`/api/households/${householdId}/foods`)).json();
      return catalog.foods.find((f: { name: { de: string } }) => f.name.de === name).id;
    },
    { householdId, name },
  );
}
