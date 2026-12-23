import { readFile, rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../tests/db/env";

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
test.afterAll(() => pool.end());

async function enter(page: Page, email: string) {
  const file = `.dev/mail-test/${encodeURIComponent(email)}.json`;
  await rm(file, { force: true });
  await pool.query("delete from rate_limit");
  await page.goto("/");
  await page.getByLabel("Oppure con un link via email").fill(email);
  await page.getByRole("button", { name: "Mandami il link" }).click();
  await expect(page.getByRole("heading", { name: "Controlla la posta" })).toBeVisible();
  await page.goto(JSON.parse(await readFile(file, "utf8")).action.url);
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();
  await expect(page.getByRole("heading", { name: "Collega la tua AI" })).toBeVisible();
}

test("la gestione si apre solo al proprietario", async ({ page, browser }) => {
  await enter(page, "capo@example.com");
  await page.goto("/impostazioni");
  await page.getByRole("link", { name: "Gestione del sito" }).click();
  await expect(page.getByRole("heading", { name: "Gestione", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dove si fermano le persone" })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/17-gestione.png`, fullPage: true });

  const other = await (await browser.newContext()).newPage();
  await other.goto("/gestione");
  await expect(other).toHaveURL(/\/$/);
  await enter(other, "curioso@example.com");
  await other.goto("/impostazioni");
  await expect(other.getByRole("heading", { name: "Impostazioni" })).toBeVisible();
  await expect(other.getByRole("link", { name: "Gestione del sito" })).toHaveCount(0);
  await other.goto("/gestione");
  await expect(other.getByRole("heading", { name: "Qui non c'è niente" })).toBeVisible();
  await expect(other.getByText("Dove si fermano le persone")).toHaveCount(0);
  await other.context().close();
});
