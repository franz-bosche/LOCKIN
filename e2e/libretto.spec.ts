import { readFile, rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../tests/db/env";

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
test.afterAll(() => pool.end());

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function withExam(page: Page, email: string) {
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
  await page.goto("/esami/nuovo");
  await page.getByLabel("Che esame è?").fill("Diritto privato");
  await page.getByLabel(/Quando lo dai/).fill(inDays(10));
  await page.getByRole("button", { name: "Aggiungi e carica" }).click();
  await expect(page.getByRole("heading", { name: "Diritto privato" })).toBeVisible();
}

const examPassed = (email: string) =>
  pool.query(`update exam set date = $2 where user_id = (select id from "user" where email = $1)`, [email, inDays(-1)]);

test("dopo l'esame si segna il voto, e il libretto fa la media", async ({ page }) => {
  const email = "libretto@example.com";
  await withExam(page, email);
  await expect(page.getByRole("heading", { name: "Com'è andata?" })).toHaveCount(0);
  await examPassed(email);

  await page.goto("/oggi");
  await expect(page.getByText("Com'è andata Diritto privato?")).toBeVisible();
  await page.getByRole("link", { name: "Segna l'esito" }).click();
  await page.getByLabel("Voto").selectOption("24");
  await page.getByLabel("CFU").fill("6");
  await page.getByRole("button", { name: "Metti nel libretto" }).click();
  await expect(page.getByText("24/30", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Lo ridò" })).toHaveCount(0);

  await page.getByRole("link", { name: "Apri il libretto" }).click();
  const past = page.getByRole("region", { name: "Aggiungi un esame già dato" });
  await past.getByLabel("Nome dell'esame").fill("Economia");
  await past.getByLabel("Quando l'hai dato").fill(inDays(-200));
  await past.getByLabel("Voto").selectOption("30L");
  await past.getByLabel("CFU").fill("12");
  await past.getByRole("button", { name: "Aggiungi al libretto" }).click();
  await expect(past.getByText("Economia è nel libretto.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "2 esami superati" })).toBeVisible();
  await expect(page.getByText("28,00")).toBeVisible();
  await expect(page.getByText("102,7", { exact: true })).toBeVisible();

  const next = page.getByRole("region", { name: /E se al prossimo/ });
  await next.getByLabel("Voto").selectOption("18");
  await next.getByLabel("CFU").fill("6");
  await expect(next.getByRole("status")).toHaveText("La media diventa 25,50, cioè 93,5 su 110.");

  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.goto("/oggi");
  await expect(page.getByRole("heading", { name: "Nessun esame, nessun piano" })).toBeVisible();
  await expect(page.getByText("Com'è andata Diritto privato?")).toHaveCount(0);
});

test("un esame non passato si sposta al prossimo appello", async ({ page }) => {
  const email = "bocciato@example.com";
  await withExam(page, email);
  await examPassed(email);
  await page.goto("/esami");
  await page.getByRole("link", { name: /Diritto privato.*Manca l'esito/ }).click();
  await page.getByLabel("Prossimo appello").fill(inDays(20));
  await page.getByRole("button", { name: "Lo ridò" }).click();
  await expect(page.getByText("giorni rimasti")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Com'è andata?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sposta l'esame" })).toBeVisible();
});
