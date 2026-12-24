import { readFile, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../tests/db/env";

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
test.afterAll(() => pool.end());

test("su un telefono stretto la barra in basso non sborda", async ({ page }) => {
  const email = "stretto@example.com";
  const file = `.dev/mail-test/${encodeURIComponent(email)}.json`;
  await rm(file, { force: true });
  await pool.query("delete from rate_limit"); // i test arrivano tutti dallo stesso indirizzo
  await page.goto("/");
  await page.getByLabel("Oppure con un link via email").fill(email);
  await page.getByRole("button", { name: "Mandami il link" }).click();
  await expect(page.getByRole("heading", { name: "Controlla la posta" })).toBeVisible();
  await page.goto(JSON.parse(await readFile(file, "utf8")).action.url);
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();
  await expect(page.getByRole("heading", { name: "Collega la tua AI" })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/oggi", "/settimana", "/esami", "/ripasso", "/palestra", "/hobby", "/hobby/nuovo", "/impostazioni"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Principale" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0);
  }
});
