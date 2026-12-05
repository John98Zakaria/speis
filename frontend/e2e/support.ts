import { expect, type Page } from "@playwright/test";

/** Signs in a new person and leaves them on the first welcome step. */
export async function signUp(page: Page, name = `E2E ${crypto.randomUUID().slice(0, 8)}`) {
  await page.goto("/login");
  await page.getByLabel("Dein Name").fill(name);
  await page.getByRole("button", { name: "Dev-Anmeldung" }).click();
  await expect(page).toHaveURL(/\/welcome\?step=household/);
}

/** Signs in a new person who went through the welcome steps; returns their household id. */
export async function signIn(page: Page, name?: string): Promise<string> {
  await signUp(page, name);
  await page.getByRole("button", { name: "Haushalt erstellen" }).click();
  await page.getByRole("button", { name: "Nicht jetzt" }).click();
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

/** The local date `offset` days from today, as YYYY-MM-DD. */
export function day(offset: number): string {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toLocaleDateString("sv-SE");
}

export async function fridge(page: Page, householdId: string): Promise<string> {
  return page.evaluate(async (householdId) => {
    const detail = await (await fetch(`/api/households/${householdId}`)).json();
    return detail.locations.find((l: { kind: string }) => l.kind === "fridge").id;
  }, householdId);
}

/** Drags a card on Eat soon to the left until its actions show. */
export async function swipeLeft(page: Page, name: string) {
  const card = page.getByRole("link", { name: new RegExp(`^${name} `) }).first();
  const box = await card.boundingBox();
  if (!box) throw new Error("card not visible");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 20, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++)
    await page.mouse.move(box.x + box.width - 20 - step * 28, y);
  await page.mouse.up();
}
