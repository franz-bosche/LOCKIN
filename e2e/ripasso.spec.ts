import { readFile, rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../tests/db/env";

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const sql = (text: string, values: unknown[] = []) => pool.query(text, values);

test.afterAll(() => pool.end());

async function loginAndOnboard(page: Page, email: string) {
  const file = `.dev/mail-test/${encodeURIComponent(email)}.json`;
  await rm(file, { force: true });
  await sql("delete from rate_limit");
  await page.goto("/");
  await page.getByLabel("Oppure con un link via email").fill(email);
  await page.getByRole("button", { name: "Mandami il link" }).click();
  await expect(page.getByRole("heading", { name: "Controlla la posta" })).toBeVisible();
  await page.goto(JSON.parse(await readFile(file, "utf8")).action.url);
  await expect(page).toHaveURL(/benvenuto/);
  await page.getByLabel(/A che ora inizi/).fill("23:59");
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();
  await expect(page.getByRole("heading", { name: "Collega la tua AI" })).toBeVisible();

  const { rows } = await sql('select id from "user" where email = $1', [email]);
  return rows[0]!.id as string;
}

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("carte personali senza AI, salva da punti deboli e ripasso per esame con extra", async ({ page }) => {
  const userId = await loginAndOnboard(page, "ripasso-carte@example.com");

  const emptyState = JSON.stringify({
    due: new Date().toISOString(),
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
  });

  // Tre esami: Analisi (futuro), Fisica (futuro), Storia (passato).
  const { rows: [analisi] } = await sql(
    "insert into exam (id, user_id, name, date) values (gen_random_uuid()::text, $1, 'Analisi I', $2) returning id",
    [userId, dayOffset(10)],
  );
  const { rows: [fisica] } = await sql(
    "insert into exam (id, user_id, name, date) values (gen_random_uuid()::text, $1, 'Fisica I', $2) returning id",
    [userId, dayOffset(15)],
  );
  const { rows: [storia] } = await sql(
    "insert into exam (id, user_id, name, date) values (gen_random_uuid()::text, $1, 'Storia passata', $2) returning id",
    [userId, dayOffset(-3)],
  );

  const src = JSON.stringify({ materialId: "m1", from: 1, to: 5 });
  const { rows: [tpAnalisi] } = await sql(
    "insert into topic (id, user_id, exam_id, position, title, minutes, source) values (gen_random_uuid()::text, $1, $2, 0, 'Limiti notevoli', 30, $3::jsonb) returning id",
    [userId, analisi!.id, src],
  );
  const { rows: [tpFisica] } = await sql(
    "insert into topic (id, user_id, exam_id, position, title, minutes, source) values (gen_random_uuid()::text, $1, $2, 0, 'Cinematica', 30, $3::jsonb) returning id",
    [userId, fisica!.id, src],
  );
  const { rows: [tpStoria] } = await sql(
    "insert into topic (id, user_id, exam_id, position, title, minutes, source) values (gen_random_uuid()::text, $1, $2, 0, 'Medioevo', 30, $3::jsonb) returning id",
    [userId, storia!.id, src],
  );

  // Un punto debole su Analisi.
  const { rows: [tk] } = await sql(
    "insert into task (id, user_id, exam_id, topic_id, kind, day, minutes, share, sort, status) values (gen_random_uuid()::text, $1, $2, $3, 'studio', $4, 30, 1, 0, 'fatto') returning id",
    [userId, analisi!.id, tpAnalisi!.id, dayOffset(-1)],
  );
  await sql(
    "insert into study_session (id, user_id, task_id, status, checks, ended_at) values (gen_random_uuid()::text, $1, $2, 'superata', $3::jsonb, now())",
    [
      userId,
      tk!.id,
      JSON.stringify([
        { question: "Quanto vale lim sin(x)/x?", answer: "Vale 1 per x che tende a 0", given: "0", ok: false, note: "Rivedi il limite notevole" },
      ]),
    ],
  );

  // Carte iniziali: una scaduta su Fisica, una futura su Analisi, una scaduta su Storia (esame passato).
  await sql(
    "insert into flashcard (id, user_id, topic_id, front, back, state, due) values (gen_random_uuid()::text, $1, $2, 'Formula velocità media', 'Delta s / Delta t', $3::jsonb, now() - interval '1 hour')",
    [userId, tpFisica!.id, emptyState],
  );
  await sql(
    "insert into flashcard (id, user_id, topic_id, front, back, state, due) values (gen_random_uuid()::text, $1, $2, 'Carta futura Analisi', 'Risposta futura', $3::jsonb, now() + interval '5 days')",
    [userId, tpAnalisi!.id, emptyState],
  );
  await sql(
    "insert into flashcard (id, user_id, topic_id, front, back, state, due) values (gen_random_uuid()::text, $1, $2, 'Carta esame passato', 'Non deve apparire', $3::jsonb, now() - interval '1 hour')",
    [userId, tpStoria!.id, emptyState],
  );

  // 1) Carte personali su /argomento/[id] (anche senza AI/summary): crea, modifica, elimina.
  await page.goto(`/argomento/${tpAnalisi!.id}`);
  await page.getByRole("button", { name: "Aggiungi una carta" }).click();
  await page.getByLabel("Fronte").fill("Teorema di Weierstrass");
  await page.getByLabel("Retro").fill("Funzione continua su compatto ammette massimo e minimo.");
  await page.getByRole("button", { name: "Salva carta" }).click();
  await expect(page.getByText("Teorema di Weierstrass")).toBeVisible();

  await page.getByText("Teorema di Weierstrass").click();
  await page.getByRole("button", { name: "Modifica" }).click();
  await page.getByLabel("Fronte").fill("Weierstrass (compatto)");
  await page.getByRole("button", { name: "Salva modifiche" }).click();
  await expect(page.getByText("Weierstrass (compatto)")).toBeVisible();

  await page.getByText("Weierstrass (compatto)").click();
  await page.getByRole("button", { name: "Elimina" }).click();
  await page.getByRole("button", { name: "Tocca ancora per eliminare" }).click();
  await expect(page.getByText("Weierstrass (compatto)")).toHaveCount(0);

  // 2) "Salva come carta" nei Punti deboli su /esami/[id].
  await page.goto(`/esami/${analisi!.id}`);
  await page.getByText("Punti deboli (1)").click();
  await page.getByRole("button", { name: "Salva come carta" }).click();
  await expect(page.getByText("Salvata nelle carte")).toBeVisible();
  const { rows: savedRows } = await sql("select id from flashcard where topic_id = $1 and front = 'Quanto vale lim sin(x)/x?'", [tpAnalisi!.id]);
  expect(savedRows).toHaveLength(1);

  // 3) /ripasso: esclude Storia passata, filtra per Analisi, vota la carta scaduta e poi usa Ripasso extra.
  await page.goto("/ripasso");
  await expect(page.getByRole("navigation", { name: "Filtra per esame" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Analisi I/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Fisica I/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Storia passata/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "2 carte" })).toBeVisible();

  await page.getByRole("link", { name: /Analisi I/ }).click();
  await expect(page).toHaveURL(new RegExp(`esame=${analisi!.id}`));
  await expect(page.getByText("Quanto vale lim sin(x)/x?")).toBeVisible();
  await page.getByRole("button", { name: "Mostra la risposta" }).click();
  await page.getByRole("button", { name: "La sapevo" }).click();
  await expect(page.getByRole("heading", { name: "Ripasso finito" })).toBeVisible();

  // Tornando su /ripasso?esame=Analisi ora non ci sono carte scadute, ma c'è Ripasso extra (2 carte).
  await page.goto(`/ripasso?esame=${analisi!.id}`);
  await expect(page.getByRole("link", { name: /Ripasso extra \(2 carte\)/ })).toBeVisible();
  await page.getByRole("link", { name: /Ripasso extra \(2 carte\)/ }).click();
  await expect(page).toHaveURL(new RegExp(`esame=${analisi!.id}&extra=1`));
  await expect(page.getByText(/Ripasso extra prima dell'esame/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "2 carte" })).toBeVisible();
});
