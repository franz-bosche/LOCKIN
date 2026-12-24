import { readFile, rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { TEST_DATABASE_URL } from "../tests/db/env";

const pool = new Pool({ connectionString: TEST_DATABASE_URL });
const sql = (text: string, values: unknown[] = []) => pool.query(text, values);
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.afterAll(() => pool.end());

async function login(page: Page, email: string) {
  const file = `.dev/mail-test/${encodeURIComponent(email)}.json`;
  await rm(file, { force: true });
  await sql("delete from rate_limit"); // i test arrivano tutti dallo stesso indirizzo
  await page.goto("/");
  await page.getByLabel("Oppure con un link via email").fill(email);
  await page.getByRole("button", { name: "Mandami il link" }).click();
  await expect(page.getByRole("heading", { name: "Controlla la posta" })).toBeVisible();
  await page.goto(JSON.parse(await readFile(file, "utf8")).action.url);
}

async function pdf(page: Page) {
  const maker = await page.context().newPage();
  const body = ["Algoritmi", "Ordinamento", "Liste", "Alberi", "Grafi"]
    .map((t) => `<section style="break-after:page"><h1>${t}</h1><p>${"Un algoritmo è una sequenza finita di passi. ".repeat(20)}</p></section>`)
    .join("");
  await maker.setContent(body);
  const buffer = await maker.pdf();
  await maker.close();
  return { name: "dispensa.pdf", mimeType: "application/pdf", buffer };
}

/** Dall'accesso al piano pronto. Il PDF è vero e viene letto nel browser. */
async function withPlan(page: Page, email: string, key = "sk-buona-1234", daily?: string) {
  await login(page, email);
  await expect(page).toHaveURL(/benvenuto/);
  await shot(page, "02-orari");
  // Orario a fine giornata: così il test non dipende dall'ora in cui gira.
  await page.getByLabel(/A che ora inizi/).fill("23:59");
  await page.getByRole("slider").last().fill("120");
  if (daily) for (const day of await page.getByRole("slider").all()) await day.fill(daily);
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();

  await expect(page.getByRole("heading", { name: "Collega la tua AI" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prima leggi qui" })).toBeVisible();
  await shot(page, "03-collega");
  await page.getByText("Ho già una chiave API").click();
  await page.getByLabel("Chiave", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Collega questa chiave" }).click();
  await page.getByRole("link", { name: "Aggiungi il primo esame" }).click();

  await page.getByLabel("Che esame è?").fill("Algoritmi e strutture dati");
  await page.getByLabel(/Quando lo dai/).fill(new Date(Date.now() + 18 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Aggiungi e carica" }).click();
  await page.getByLabel("Materiali", { exact: true }).setInputFiles(await pdf(page));
  await expect(page.getByText("5 pagine")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Crea il piano" }).click();
  await expect(page.getByRole("heading", { name: "Il piano" })).toBeVisible();
  await expect(page.getByText("Grafi e visite").first()).toBeVisible();
}

const skipTimer = (email: string) =>
  sql("update study_session set running_since = now() - interval '1 hour' where status = 'attiva' and user_id = (select id from \"user\" where email = $1)", [email]);

/** Fa passare uno o più giorni. In una sola query: la pagina aperta si aggiorna da sola e tra due query chiuderebbe ieri senza impegni. */
const dayPasses = (email: string, days = 1) =>
  sql(
    `with u as (select id from "user" where email = $1),
      moved as (update task set day = day - $2::int where user_id = (select id from u))
    update profile set streak = 4, best = 6, open_from = open_from - $2::int where user_id = (select id from u)`,
    [email, days],
  );

async function answer(page: Page, text: string) {
  await expect(page.getByRole("heading", { name: "Dimostralo" })).toBeVisible();
  for (const box of await page.getByRole("textbox").all()) await box.fill(text);
  await page.getByLabel("Foto degli appunti", { exact: true }).setInputFiles({ name: "appunti.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Consegna" }).click();
}

test("dall'iscrizione alla verifica superata", async ({ page }) => {
  await page.goto("/");
  await shot(page, "01-ingresso");
  await withPlan(page, "uno@example.com");
  const planDays = page.locator("section", { has: page.getByRole("heading", { name: "Il piano" }) }).getByRole("heading", { level: 3 });
  await expect(planDays).toHaveCount(18);
  await shot(page, "04-esame");
  const moved = new Date(Date.now() + 25 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Data dell'esame").fill(moved);
  await page.getByRole("button", { name: "Sposta l'esame" }).click();
  await expect(page.getByText("Data spostata e piano ricalcolato.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Data dell'esame")).toHaveValue(moved);

  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await expect(page.getByText("Sessione principale, alle 23:59")).toBeVisible();
  await shot(page, "05-oggi");

  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  const finish = page.getByRole("button", { name: "Ho finito, interrogami" });
  await expect(finish).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Quiz" })).toHaveCount(0);
  await expect(page.locator(".katex-display .mfrac").first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "Merge sort" })).toBeVisible();
  await shot(page, "06-sessione");

  await page.getByRole("tab", { name: "Spiegami" }).click();
  await page.getByLabel("Cosa non ti è chiaro?").fill("Cos'è un algoritmo?");
  await page.getByRole("button", { name: "Chiedi" }).click();
  await expect(page.getByText("prima o poi finisce.")).toBeVisible();

  await page.getByRole("button", { name: "Metti in pausa" }).click();
  await expect(page.getByText("Fermo.")).toBeVisible();
  await page.getByRole("button", { name: "Riprendi" }).click();
  await expect(page.getByRole("button", { name: "Metti in pausa" })).toBeVisible();

  await skipTimer("uno@example.com");
  await page.reload();
  await finish.click();
  await shot(page, "07-domande");
  await answer(page, "non lo so");
  await expect(page.getByRole("heading", { name: "Non ci siamo" })).toBeVisible();
  await shot(page, "08-rifare");

  await page.getByRole("button", { name: "Riprova adesso" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await skipTimer("uno@example.com");
  await page.reload();
  await finish.click();
  await answer(page, "giusto, perché dimezza ogni volta");
  await expect(page.getByRole("heading", { name: "Chiusa" })).toBeVisible();
  await shot(page, "09-chiusa");

  await page.getByRole("link", { name: "Torna a oggi" }).click();
  await expect(page.getByText("La principale è chiusa")).toBeVisible();
  await expect(page.getByRole("link", { name: "8 carte da ripassare" })).toBeVisible();
  await page.getByRole("link", { name: "Esami", exact: true }).click();
  await shot(page, "09b-esami");
  await page.getByRole("region", { name: "Ripasso" }).getByRole("link", { name: "Ripassa 8 carte" }).click();
  await page.getByRole("button", { name: "Mostra la risposta" }).click();
  await shot(page, "10-ripasso");
  await page.getByRole("button", { name: "La sapevo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "7 carte" })).toBeVisible();

  await page.getByRole("link", { name: "Impostazioni" }).click();
  await expect(page.getByText("chiave che finisce per 1234")).toBeVisible();
  await shot(page, "11-impostazioni");
});

test("se salti, la schermata è rossa e l'impegno torna", async ({ page }) => {
  await withPlan(page, "due@example.com");
  const { rows } = await sql("select id from \"user\" where email = 'due@example.com'");
  const id = rows[0].id;
  await dayPasses("due@example.com");

  await page.goto("/oggi");
  await expect(page.getByRole("heading", { name: "Ieri hai saltato" })).toBeVisible();
  await expect(page.locator('[data-field="debito"]')).toBeVisible();
  await shot(page, "12-saltato");
  await page.getByRole("button", { name: "Non avevo voglia" }).click();
  await expect(page.getByText("La voglia non è un requisito")).toBeVisible();
  await page.getByRole("button", { name: "Fammi vedere oggi" }).click();
  await expect(page.getByText("Serie a zero. Record 6.")).toBeVisible();
  await expect(page.getByText("Recupero, rimandato una volta").first()).toBeVisible();

  await sql("update profile set main_time = '00:00' where user_id = $1", [id]);
  await page.goto("/oggi");
  await expect(page.getByText("Dovevi iniziare alle 00:00")).toBeVisible();
  await shot(page, "13-ritardo");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "14-desktop");
});

test("chi stava male riprende la serie", async ({ page }) => {
  await withPlan(page, "tre@example.com");
  await dayPasses("tre@example.com");
  await page.goto("/oggi");
  await page.getByRole("button", { name: "Stavo male" }).click();
  await expect(page.getByText("Ti ho ridato la serie")).toBeVisible();
  await page.getByRole("button", { name: "Fammi vedere oggi" }).click();
  await expect(page.getByText("Serie di 4 giorni")).toBeVisible();
});

test("chi stava male due giorni di fila riprende la serie", async ({ page }) => {
  await withPlan(page, "sei@example.com");
  await dayPasses("sei@example.com", 2);
  await page.goto("/oggi");
  await page.getByRole("button", { name: "Stavo male" }).click();
  await expect(page.getByText("Ti ho ridato la serie")).toBeVisible();
  await page.getByRole("button", { name: "Fammi vedere oggi" }).click();
  await expect(page.getByText("Serie di 4 giorni")).toBeVisible();
});

test("AI esaurita: la verifica resta in sospeso e le risposte non si perdono", async ({ page }) => {
  await withPlan(page, "quattro@example.com");
  await page.goto("/oggi");
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("quattro@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await expect(page.getByRole("heading", { name: "Dimostralo" })).toBeVisible();
  await sql("delete from ai_connection where user_id = (select id from \"user\" where email = 'quattro@example.com')");
  await answer(page, "giusto e salvato");
  await expect(page.getByText("Le risposte sono salvate.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox").first()).toHaveValue("giusto e salvato");
});

test("chiave rifiutata, accessi negati ed eliminazione", async ({ page, request }) => {
  for (const path of ["/oggi", "/esami", "/impostazioni"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
  expect((await request.post("/api/ai/prepara", { data: { topicId: "x" } })).status()).toBe(401);

  await withPlan(page, "cinque@example.com");
  await sql("insert into \"user\" (id, name, email) values ('altro', '', 'altro@example.com')");
  await sql("insert into exam (id, user_id, name, date) values ('altro', 'altro', 'Altro', current_date + 30)");
  const { rows } = await sql(
    `insert into topic (id, user_id, exam_id, position, title, minutes, source)
     values ('altro', 'altro', 'altro', 0, 'Di un altro', 30, '{"materialId":"x","from":1,"to":1}') returning id`,
  );
  expect((await page.goto(`/argomento/${rows[0].id}`))!.status()).toBe(404);
  const stolen = await page.evaluate((topicId) => fetch("/api/ai/prepara", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topicId }) }).then((r) => r.status), rows[0].id);
  expect(stolen).toBe(404);

  const start = await page.request.get("/api/ai/openrouter/start", { maxRedirects: 0 });
  const target = new URL(start.headers().location!);
  expect(target.origin + target.pathname).toBe("https://openrouter.ai/auth");
  expect(target.searchParams.get("callback_url")).toMatch(/\/api\/ai\/openrouter\/callback$/);
  expect(target.searchParams.get("code_challenge")).toHaveLength(43);
  const back = await page.request.get("/api/ai/openrouter/callback", { maxRedirects: 0 });
  expect(back.headers().location).toMatch(/collega\?esito=errore$/);

  await page.goto("/impostazioni");
  await page.getByRole("button", { name: "Scollega questa AI" }).click();
  await page.getByRole("button", { name: "Tocca ancora per scollegarla" }).click();
  await page.getByRole("link", { name: "Collega la tua AI" }).click();
  await page.getByText("Ho già una chiave API").click();
  await page.getByLabel("Chiave", { exact: true }).fill("AIza-prova");
  await expect(page.getByRole("combobox")).toHaveValue("google");
  await page.getByLabel("Chiave", { exact: true }).fill("sk-rotta-1234");
  await expect(page.getByRole("combobox")).toHaveValue("openai");
  await page.getByRole("button", { name: "Collega questa chiave" }).click();
  await expect(page.getByText("La tua AI ha rifiutato la chiave")).toBeVisible();

  await page.goto("/impostazioni");
  await page.getByText("Elimina il mio account").click();
  await page.getByLabel("Scrivi elimina per confermare").fill("elimina");
  await page.getByRole("button", { name: "Elimina tutto" }).click();
  await expect(page).toHaveURL("/");
  expect((await sql("select 1 from \"user\" where email = 'cinque@example.com'")).rowCount).toBe(0);
});

test("il login con Google parte con l'indirizzo giusto", async ({ page, baseURL }) => {
  await page.route("https://accounts.google.com/**", (r) => r.fulfill({ body: "Google" }));
  await page.goto("/");
  await page.getByRole("button", { name: "Entra con Google" }).click();
  await page.waitForURL("https://accounts.google.com/**");
  const asked = new URL(page.url()).searchParams;
  expect(asked.get("client_id")).toBe("client-di-prova");
  expect(asked.get("prompt")).toBe("select_account");
  expect(asked.get("redirect_uri")).toBe(`${baseURL}/api/auth/callback/google`);
});

test("è installabile e avvisa quando manca la rete", async ({ page, context, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active && new Promise((ok) => setTimeout(ok, 300))));
  await context.setOffline(true);
  await page.goto("/privacy").catch(() => {});
  await expect(page.getByRole("heading", { name: "Sei senza rete" })).toBeVisible();
});

test("un piano che lascia fuori dei capitoli si completa", async ({ page }) => {
  await withPlan(page, "sette@example.com");
  await sql(
    `update material set pages = (select jsonb_agg('testo ' || i) from generate_series(1, 200) i) where user_id = (select id from "user" where email = 'sette@example.com')`,
  );
  await page.reload();
  await expect(page.getByText("Il piano è incompleto: 195 pagine sono rimaste fuori.")).toBeVisible();
  await page.getByRole("button", { name: "Completa il piano" }).click();
  await expect(page.getByText("Il piano è incompleto")).toBeHidden();
  await page.getByText("Tutti gli argomenti").click();
  await expect(page.getByText(/dispensa, pagine \d+-200/).first()).toBeVisible();
  await shot(page, "15-completo");
});

test("la pagina dei dati dice a chi scrivere", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "support.lock.in.2027@gmail.com" })).toHaveAttribute("href", "mailto:support.lock.in.2027@gmail.com");
  await expect(page.getByText("Francesco Boscherini")).toBeVisible();
  await shot(page, "16-privacy");
});

test("studiare in anticipo e non finire non fa perdere la serie", async ({ page }) => {
  await withPlan(page, "otto@example.com", undefined, "30"); // mezz'ora: un solo impegno al giorno
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("otto@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await answer(page, "giusto, perché dimezza ogni volta");
  await expect(page.getByRole("heading", { name: "Chiusa" })).toBeVisible();

  await page.getByRole("link", { name: "Torna a oggi" }).click();
  await expect(page.getByRole("heading", { name: "Hai finito. Vuoi portarti avanti?" })).toBeVisible();
  await page.getByRole("button", { name: "Porta avanti e inizia" }).click();
  await expect(page).toHaveURL(/\/sessione\//);
  await expect(page.getByRole("timer")).toBeVisible();

  await page.goto("/oggi");
  await expect(page.getByRole("heading", { name: "Portato avanti" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Riprendi/ })).toBeVisible();

  await dayPasses("otto@example.com");
  await page.goto("/oggi");
  await expect(page.getByRole("heading", { name: "Ieri hai saltato" })).toHaveCount(0);
  await expect(page.getByText("Serie di 5 giorni.")).toBeVisible();
  await expect(page.getByText("Recupero, rimandato")).toHaveCount(0);

  // Chiude l'impegno di oggi, anticipa il successivo e lo chiude: su Oggi resta visibile come Verificato.
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("otto@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await answer(page, "giusto, perché dimezza ogni volta");
  await expect(page.getByRole("heading", { name: "Chiusa" })).toBeVisible();
  await page.getByRole("link", { name: "Torna a oggi" }).click();

  await page.getByRole("button", { name: "Porta avanti e inizia" }).click();
  await expect(page).toHaveURL(/\/sessione\//);
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("otto@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await answer(page, "giusto, perché dimezza ogni volta");
  await expect(page.getByRole("heading", { name: "Chiusa" })).toBeVisible();
  await page.getByRole("link", { name: "Torna a oggi" }).click();

  const earlySection = page.locator("section", { has: page.getByRole("heading", { name: "Portato avanti" }) });
  await expect(earlySection).toBeVisible();
  await expect(earlySection.getByText("Verificato")).toBeVisible();
  await expect(earlySection.getByRole("button")).toHaveCount(0);

  // Passa un altro giorno: oggi è vuoto (l'impegno di oggi è già stato chiuso ieri), quindi propone di portarsi avanti.
  await dayPasses("otto@example.com");
  await page.goto("/oggi");
  await expect(page.getByRole("heading", { name: "Oggi sei libero. Vuoi portarti avanti?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Oggi niente in programma" })).toHaveCount(0);
  await page.getByRole("button", { name: "Porta avanti e inizia" }).click();
  await expect(page).toHaveURL(/\/sessione\//);
  await expect(page.getByRole("timer")).toBeVisible();
});

test("la pagina progressi mostra serie, calendario, ore e argomenti senza scorrimento orizzontale", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await withPlan(page, "nove@example.com");
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await page.getByRole("link", { name: "Progressi" }).click();
  await expect(page).toHaveURL(/\/progressi$/);
  await expect(page.getByRole("heading", { name: "Progressi" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ultimi 60 giorni" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ore studiate" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Argomenti per esame" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Algoritmi e strutture dati" })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test("i punti deboli mostrano gli errori delle verifiche con correzione e link", async ({ page }) => {
  await withPlan(page, "dieci@example.com");
  const examUrl = page.url();
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("dieci@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await answer(page, "non lo so");
  await expect(page.getByRole("heading", { name: "Non ci siamo" })).toBeVisible();

  await page.goto(examUrl);
  await page.getByText(/Punti deboli \(\d+\)/).click();
  const weakDetails = page.locator("details", { has: page.getByText(/Punti deboli/) });
  await expect(weakDetails.getByText("Hai risposto: non lo so").first()).toBeVisible();
  await expect(weakDetails.getByText("Risposta attesa:").first()).toBeVisible();
  await expect(weakDetails.locator('a[href^="/argomento/"]').first()).toBeVisible();
});

test("lo so già toglie dallo studio senza avviso di pagine fuori e si può annullare", async ({ page }) => {
  await withPlan(page, "undici@example.com");
  const examUrl = page.url();
  await page.getByText("Tutti gli argomenti").click();
  const firstTopicLink = page.locator("details", { has: page.getByText("Tutti gli argomenti") }).locator('a[href^="/argomento/"]').first();
  const topicTitle = (await firstTopicLink.locator("span").first().textContent())!.trim();
  await firstTopicLink.click();

  await page.getByRole("button", { name: "Lo so già", exact: true }).click();
  await expect(page.getByRole("button", { name: /Annulla/ })).toBeVisible();

  await page.goto(examUrl);
  await expect(page.getByText("Il piano è incompleto")).toHaveCount(0);
  await expect(page.getByText("1 lo sai già")).toBeVisible();
  await page.getByText("Tutti gli argomenti").click();
  const allTopics = page.locator("details", { has: page.getByText("Tutti gli argomenti") });
  const row = allTopics.locator("li", { hasText: topicTitle });
  await expect(row.getByText("Lo sai già")).toBeVisible();
  await expect(row.getByText("Chiuso")).toHaveCount(0);

  await row.getByRole("link").click();
  await page.getByRole("button", { name: /Annulla/ }).click();
  await expect(page.getByRole("button", { name: "Lo so già", exact: true })).toBeVisible();
  await page.goto(examUrl);
  await expect(page.getByText("lo sai già")).toHaveCount(0);
  await page.getByText("Tutti gli argomenti").click();
  const restoredRow = page.locator("details", { has: page.getByText("Tutti gli argomenti") }).locator("li", { hasText: topicTitle });
  await expect(restoredRow.getByText(/pagine \d+-\d+/)).toBeVisible();
});

test("scarica il calendario .ics del piano dall'esame", async ({ page }) => {
  await withPlan(page, "dodici@example.com");
  const openDays = await page.locator("section", { has: page.getByRole("heading", { name: "Il piano" }) }).getByRole("heading", { level: 3 }).count();
  expect(openDays).toBeGreaterThan(0);

  await expect(page.getByText("Il file è una copia del piano attuale")).toBeVisible();
  const link = page.getByRole("link", { name: "Scarica calendario (.ics)" });
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/api\/calendario\//);

  const response = await page.request.get(href!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/calendar");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["content-disposition"]).toContain('filename="lockin-algoritmi-e-strutture-dati.ics"');

  const body = await response.text();
  expect(body).toContain("BEGIN:VCALENDAR\r\n");
  expect((body.match(/BEGIN:VEVENT/g) ?? []).length).toBe(openDays);

  // Controlla che DTSTART corrisponda esattamente alle 23:59 (impostate in withPlan) nel fuso orario del profilo.
  const dtMatch = body.match(/DTSTART:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
  expect(dtMatch).not.toBeNull();
  const startUtc = new Date(`${dtMatch![1]}-${dtMatch![2]}-${dtMatch![3]}T${dtMatch![4]}:${dtMatch![5]}:${dtMatch![6]}Z`);
  const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const localHHMM = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(startUtc);
  expect(localHHMM).toBe("23:59");
});

test("simulazione d'esame: avvia, il timer continua dopo reload, consegna, voto e correzioni", async ({ page }) => {
  await withPlan(page, "tredici@example.com");
  const examUrl = page.url();
  // Si sblocca solo dopo una verifica superata: le domande sono le stesse.
  await expect(page.getByText("Si sblocca quando superi la verifica")).toBeVisible();
  await expect(page.getByRole("button", { name: "Avvia simulazione (45 min)" })).toHaveCount(0);
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Riassunto" })).toBeVisible();
  await skipTimer("tredici@example.com");
  await page.reload();
  await page.getByRole("button", { name: "Ho finito, interrogami" }).click();
  await answer(page, "giusto, perché dimezza ogni volta");
  await expect(page.getByRole("heading", { name: "Chiusa" })).toBeVisible();
  await page.goto(examUrl);
  await expect(page.getByRole("button", { name: "Avvia simulazione (45 min)" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Avvia simulazione (45 min)" }).click();
  await expect(page).toHaveURL(/\/simulazione\//);
  await expect(page.getByRole("timer")).toBeVisible();

  // Simula 5 minuti trascorsi sul server e ricarica: il timer non riparte da 45:00.
  await sql("update exam_simulation set started_at = now() - interval '5 minutes' where user_id = (select id from \"user\" where email = 'tredici@example.com')");
  await page.reload();
  const timerText = (await page.getByRole("timer").textContent())!.trim();
  expect(timerText).toMatch(/^39:|^40:00$/);

  const boxes = await page.getByRole("textbox").all();
  expect(boxes).toHaveLength(6);
  await boxes[0]!.fill("giusto 1");
  await boxes[1]!.fill("giusto 2");
  await boxes[2]!.fill("giusto 3");
  await boxes[3]!.fill("giusto 4");
  await boxes[4]!.fill("parziale 5");
  await boxes[5]!.fill("sbagliata 6");

  await page.getByRole("button", { name: "Consegna simulazione" }).click();
  await expect(page.getByRole("heading", { name: "23/30" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Il voto è indicativo")).toBeVisible();
  await expect(page.getByText("Giusta").first()).toBeVisible();
  await expect(page.getByText("Parziale").first()).toBeVisible();
  await expect(page.getByText("Sbagliata").first()).toBeVisible();
  await expect(page.locator('a[href^="/argomento/"]').first()).toBeVisible();

  // Sulla pagina dell'esame compare la simulazione passata con il voto.
  await page.goto(examUrl);
  await expect(page.getByRole("link", { name: /23\/30/ })).toBeVisible();
  // Simulazione e punti deboli stanno sopra il piano, che può essere lungo.
  const titles = await page.getByRole("heading", { level: 2 }).allTextContents();
  expect(titles.indexOf("Simulazione d'esame")).toBeLessThan(titles.indexOf("Il piano"));
  await shot(page, "24-esame");

  // Seconda simulazione: cade la rete su salvataggio e consegna, poi si riprova senza perdere le risposte scritte.
  await page.getByRole("button", { name: "Avvia simulazione (45 min)" }).click();
  await expect(page).toHaveURL(/\/simulazione\//);
  await expect(page.getByRole("timer")).toBeVisible();

  await page.route("**/api/simulazione/salva", (route) => route.abort());
  let failedOnce = false;
  await page.route("**/api/ai/simulazione", (route) => {
    if (!failedOnce) {
      failedOnce = true;
      return route.abort();
    }
    return route.continue();
  });

  const retryBoxes = await page.getByRole("textbox").all();
  expect(retryBoxes).toHaveLength(6);
  for (const box of retryBoxes) await box.fill("giusto");
  await page.getByRole("button", { name: "Consegna simulazione" }).click();
  await expect(page.getByText("Le risposte restano in questa pagina: riprova la correzione.")).toBeVisible();

  await page.unroute("**/api/simulazione/salva");
  await page.unroute("**/api/ai/simulazione");
  await page.getByRole("button", { name: "Riprova la correzione" }).click();
  await expect(page.getByRole("heading", { name: "30/30" })).toBeVisible({ timeout: 15_000 });
});

test("visione d'insieme su Oggi: nascosta con 1 esame, visibile con 2 e senza sbordi a 320px", async ({ page }) => {
  await withPlan(page, "visione@example.com");

  // Con un solo esame la visione d'insieme non compare.
  await page.getByRole("link", { name: "Oggi", exact: true }).click();
  await expect(page.locator('section[aria-label="Visione d\'insieme"]')).toHaveCount(0);

  // Aggiunge un secondo esame con materiali e piano.
  await page.getByRole("link", { name: "Esami", exact: true }).click();
  await page.getByRole("link", { name: "Aggiungi un esame" }).click();
  await page.getByLabel("Che esame è?").fill("Fisica");
  await page.getByLabel(/Quando lo dai/).fill(new Date(Date.now() + 26 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Aggiungi e carica" }).click();
  await page.getByLabel("Materiali", { exact: true }).setInputFiles(await pdf(page));
  await expect(page.getByText("5 pagine")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Crea il piano" }).click();
  await expect(page.getByRole("heading", { name: "Il piano" })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("link", { name: "Oggi", exact: true }).click();

  const overview = page.locator('section[aria-label="Visione d\'insieme"]');
  await expect(overview).toBeVisible();
  await expect(overview.getByRole("heading", { level: 2 })).toHaveText(/^Oggi(: | solo )/);
  await expect(overview.getByRole("link", { name: "Algoritmi e strutture dati" })).toBeVisible();
  await expect(overview.getByRole("link", { name: "Fisica" })).toBeVisible();

  // I giorni si aprono con un tocco e arrivano alla vigilia dell'ultimo esame, compresi quelli riservati.
  const bars = overview.getByRole("list", { name: "Giorni e esami" }).getByRole("listitem");
  await expect(bars).toHaveCount(0);
  await overview.getByText("Come si dividono i giorni").click();
  await expect(bars).toHaveCount(26);
  await expect(bars.last()).toHaveAttribute("aria-label", /giorno riservato a Fisica/);
  await shot(page, "27-visione");
  expect(await bars.first().getAttribute("aria-label")).toContain("Oggi:");

  // Il bottone Inizia della sessione principale resta sopra la visione d'insieme.
  const startBox = await page.getByRole("button", { name: "Inizia", exact: true }).boundingBox();
  const overviewBox = await overview.boundingBox();
  expect(startBox!.y).toBeLessThan(overviewBox!.y);

  // Nessuno sbordo orizzontale a 320px.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test("più ore al giorno anticipano la fine dello studio e il ricalcolo lo dice", async ({ page }) => {
  await withPlan(page, "quattordici@example.com");
  const examUrl = page.url();
  const end = page.getByText(/Finisci di studiare .+, poi solo ripassi/);
  const before = await end.textContent();

  await page.goto("/impostazioni");
  for (const day of await page.getByRole("slider").all()) await day.fill("480");
  await page.getByRole("button", { name: "Salva gli orari" }).click();
  await expect(page.getByText("Orari salvati e piano ricalcolato.")).toBeVisible();

  await page.goto(examUrl);
  await expect(end).toBeVisible();
  expect(await end.textContent()).not.toBe(before);
  await page.getByRole("button", { name: "Ricalcola il piano" }).click();
  await expect(page.getByText(/Il piano era già aggiornato\. Finisci di studiare/)).toBeVisible();
  await shot(page, "25-piu-ore");
});

test("con due esami la pagina dice con chi si dividono le ore", async ({ page }) => {
  await withPlan(page, "quindici@example.com");
  const first = page.url();
  await expect(page.getByText(/Le ore di ogni giorno sono divise/)).toHaveCount(0);

  await page.goto("/esami/nuovo");
  await page.getByLabel("Che esame è?").fill("Fisica");
  await page.getByLabel(/Quando lo dai/).fill(new Date(Date.now() + 25 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Aggiungi e carica" }).click();
  await page.getByLabel("Materiali", { exact: true }).setInputFiles(await pdf(page));
  await expect(page.getByText("5 pagine")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Crea il piano" }).click();
  await expect(page.getByRole("heading", { name: "Il piano" })).toBeVisible();

  await page.goto(first);
  await expect(page.getByText(/Le ore di ogni giorno sono divise con Fisica\. Da .+ lavori solo a questo esame\./)).toBeVisible();
  await shot(page, "26-due-esami");
});

test("palestra senza studio: si sceglie all'ingresso, si allena, e un salto slitta al primo giorno libero", async ({ page }) => {
  const email = "palestra@example.com";
  const user = `(select id from "user" where email = '${email}')`;
  await login(page, email);
  await page.getByLabel(/^Studio/).uncheck();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();
  await expect(page.getByText("Scegli almeno una cosa")).toBeVisible();
  await page.getByLabel(/^Palestra/).check();
  await shot(page, "31-ingresso-ambiti");
  await page.getByRole("button", { name: "Continua" }).click();

  // Tutti i giorni tranne domani: oggi tocca, domani è il primo giorno libero.
  await expect(page.getByRole("heading", { name: "Palestra", exact: true })).toBeVisible();
  const names = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
  const { rows } = await sql("select extract(dow from (now() at time zone time_zone))::int as dow from profile where user_id = " + user);
  const rest = names[(rows[0].dow + 1) % 7]!;
  for (const n of names) await page.getByLabel(n).setChecked(n !== rest);
  await page.getByLabel("A che ora?").fill("23:59");
  await shot(page, "32-palestra");
  await page.getByRole("button", { name: "Comincia" }).click();

  const card = page.getByRole("region", { name: "Palestra" });
  await expect(card.getByText("Alle 23:59, 1 h.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Esami" })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await shot(page, "33-oggi-palestra");

  await card.getByRole("button", { name: "Inizia l'allenamento" }).click();
  const finish = page.getByRole("button", { name: "Ho finito" });
  await expect(finish).toBeDisabled();
  await shot(page, "34-allenamento");
  await sql(`update activity set running_since = now() - interval '1 hour' where user_id = ${user}`);
  await page.reload();
  await finish.click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
  await page.getByRole("link", { name: "Torna a oggi" }).click();
  await expect(card.getByText("Serie di 1 allenamento.")).toBeVisible();

  // Come se l'allenamento di ieri non fosse mai stato fatto e oggi fosse il giorno libero.
  await sql(`delete from activity where user_id = ${user}`);
  await sql(`update area set streak = 5, best = 5, open_from = open_from - 1,
    days = (select jsonb_agg((d::int + 6) % 7) from jsonb_array_elements_text(days) d) where user_id = ${user}`);
  await page.reload();
  await expect(card.getByText(/Recupero di quello saltato/)).toBeVisible();
  await expect(card.getByText("Serie a zero. Record 5.")).toBeVisible();

  // Lo studio si aggiunge dopo, da Impostazioni.
  await page.goto("/esami/nuovo");
  await expect(page).toHaveURL(/impostazioni/);
  await page.getByRole("button", { name: "Salva gli orari" }).click();
  await expect(page.getByRole("link", { name: "Esami" })).toBeVisible();
});

test("studio e palestra insieme: due cose in Oggi e un timer alla volta", async ({ page }) => {
  const email = "insieme@example.com";
  const user = `(select id from "user" where email = '${email}')`;
  await withPlan(page, email);
  await page.goto("/impostazioni");
  await page.getByRole("link", { name: "Aggiungi la palestra" }).click();
  await expect(page).toHaveURL(/palestra/);
  for (const n of ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"]) await page.getByLabel(n).check();
  await page.getByLabel("Domenica").uncheck();
  await page.getByLabel("A che ora?").fill("23:58");
  await page.getByRole("button", { name: "Comincia" }).click();
  await expect(page).toHaveURL(/oggi/);
  await expect(page.getByText("Sessione principale, alle 23:59")).toBeVisible();
  const card = page.getByRole("region", { name: "Palestra" });
  await expect(card).toBeVisible();
  await shot(page, "35-oggi-insieme");
  await sql(`update exam set date = (now() at time zone 'Europe/Rome')::date + 9 where user_id = ${user}`);
  await sql(`update area set days = '[0,1,2,3,4,5,6]' where user_id = ${user}`);
  await page.reload();
  await expect(card.getByText("Versione corta: tra 9 giorni hai Algoritmi e strutture dati.")).toBeVisible();
  await expect(card.getByText("Alle 23:58, 35 min.")).toBeVisible();
  await shot(page, "51-sotto-esame");

  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ho finito, interrogami" })).toBeVisible();
  // Di domenica l'allenamento non è previsto: lo si rende tale.
  await sql(`update area set days = '[0,1,2,3,4,5,6]' where user_id = ${user}`);
  await page.goto("/oggi");
  await card.getByRole("button", { name: "Inizia l'allenamento" }).click();
  await expect(page.getByRole("button", { name: "Metti in pausa" })).toBeVisible();
  const { rows } = await sql(`select running_since from study_session where user_id = ${user}`);
  expect(rows).toEqual([{ running_since: null }]);
});

test("palestra con scheda: la crea l'AI, si segnano i pesi e si vedono i progressi", async ({ page }) => {
  const email = "scheda@example.com";
  const user = `(select id from "user" where email = '${email}')`;
  await withPlan(page, email);
  await page.goto("/palestra");
  await page.getByLabel("A che ora?").fill("23:59");
  await page.getByRole("button", { name: "Comincia" }).click();
  await expect(page).toHaveURL(/oggi/);
  await sql(`update area set days = '[0,1,2,3,4,5,6]', open_from = (now() at time zone 'Europe/Rome')::date where user_id = ${user}`);
  await page.goto("/oggi");
  await page.getByRole("link", { name: "Aggiungi la scheda" }).click();

  const editor = page.getByLabel(/^La tua scheda/);
  await page.getByLabel("Foto della scheda", { exact: true }).setInputFiles({ name: "scheda.png", mimeType: "image/png", buffer: PNG });
  await expect(editor).toHaveValue("Dalla foto\nTrazioni 3xmax");
  await page.getByText("Falla creare alla tua AI").click();
  await page.getByLabel(/Dolori o infortuni/).fill("spalla destra");
  await page.getByRole("button", { name: "Crea la scheda" }).click();
  await expect(editor).toHaveValue(/Giorno A\nPanca piana 2x8/);
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "41-scheda");
  const good = await editor.inputValue();
  await editor.fill("Panca piana");
  await expect(page.getByText(/non c'è nessun esercizio/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Salva la scheda" })).toBeDisabled();
  await editor.fill(good);
  await page.getByRole("button", { name: "Salva la scheda" }).click();
  await expect(page.getByRole("heading", { name: /Giorno A, la prossima/ })).toBeVisible();

  await page.goto("/oggi");
  await page.getByRole("button", { name: "Inizia l'allenamento" }).click();
  await expect(page.getByRole("heading", { name: "Giorno A" })).toBeVisible();
  await sql(`update activity set running_since = now() - interval '1 hour' where user_id = ${user}`);
  await page.reload();
  const finish = page.getByRole("button", { name: "Ho finito" });
  await expect(page.getByText("Il tempo c'è, ma mancano 2 serie da segnare.")).toBeVisible();
  await expect(finish).toBeDisabled();
  const bench = page.getByRole("form", { name: "Panca piana" });
  await bench.getByLabel("Peso in kg").fill("sessanta");
  await bench.getByRole("button", { name: "Segna la serie 1 di 2" }).click();
  await expect(bench.getByText("Scrivi il peso in numeri.")).toBeVisible();
  await bench.getByLabel("Peso in kg").fill("62,5");
  await bench.getByRole("button", { name: "Segna la serie 1 di 2" }).click();
  await expect(page.getByText("Serie 1: 62,5 kg × 8")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await shot(page, "42-serie");
  await bench.getByRole("button", { name: "Segna la serie 2 di 2" }).click();
  await expect(page.getByText("Serie 2: 62,5 kg × 8")).toBeVisible();
  await finish.click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();

  // Come se fosse passato qualche giorno e il ciclo fosse tornato alla panca.
  await sql(`update activity set day = day - 3, workout = 'Giorno B' where user_id = ${user}`);
  await page.goto("/oggi");
  await page.getByRole("button", { name: "Inizia l'allenamento" }).click();
  await expect(page.getByText("Ultima volta: 62,5 kg × 8, 62,5 kg × 8")).toBeVisible();
  await sql(`update activity set running_since = now() - interval '1 hour' where status = 'attiva' and user_id = ${user}`);
  await expect(bench.getByLabel("Peso in kg")).toHaveValue("62,5");
  await bench.getByLabel("Peso in kg").fill("65");
  await bench.getByRole("button", { name: "Segna la serie 1 di 2" }).click();
  await expect(page.getByText("Serie 1: 65 kg × 8")).toBeVisible();
  await bench.getByRole("button", { name: "Segna la serie 2 di 2" }).click();
  await expect(page.getByText("Serie 2: 65 kg × 8")).toBeVisible();
  await finish.click();
  await expect(page.getByText("65 kg × 8, +2,5 kg rispetto all'ultima volta")).toBeVisible();
  await page.goto("/palestra");
  await expect(page.getByText(/65 kg × 8, \+2,5 kg dall'inizio/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await shot(page, "43-progressi");
});

test("hobby con un traguardo: tappe dell'AI, timer, tappa chiusa, e tutto nella barra", async ({ page }) => {
  const email = "hobby@example.com";
  const user = `(select id from "user" where email = '${email}')`;
  await withPlan(page, email);
  const nav = page.getByRole("navigation", { name: "Principale" });
  await page.setViewportSize({ width: 320, height: 640 });
  for (const name of ["Oggi", "Esami", "Palestra", "Hobby", "Impostazioni"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Ripasso" })).toHaveCount(0);
  await nav.getByRole("link", { name: "Esami" }).click();
  const review = page.getByRole("region", { name: "Ripasso" });
  await expect(review.getByText("Nessuna carta da ripassare oggi.")).toBeVisible();
  await nav.getByRole("link", { name: "Hobby" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await shot(page, "61-barra-320");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Aggiungi un hobby" }).click();
  await page.getByLabel("Che hobby è?").fill("Chitarra");
  await page.getByLabel(/Dove vuoi arrivare/).fill("Suonare Wonderwall dall'inizio alla fine");
  await page.getByLabel(/Quante ore a settimana/).fill("tre");
  await page.getByRole("button", { name: "Comincia" }).click();
  await expect(page.getByText("Scrivi quante ore.")).toBeVisible();
  await page.getByLabel(/Quante ore a settimana/).fill("3");
  await shot(page, "62-nuovo-hobby");
  await page.getByRole("button", { name: "Comincia" }).click();

  await page.getByLabel(/Da dove parti/).fill("So fare due accordi");
  await page.getByRole("button", { name: "Dividi in tappe" }).click();
  await expect(page.getByLabel(/Le tappe da fare/)).toHaveValue("Suonare tre accordi senza fermarsi, 4 h\nSuonare la strofa a tempo, 6 h");
  await page.getByRole("button", { name: "Salva le tappe" }).click();
  await expect(page.getByText(/Di questo passo arrivi verso/)).toBeVisible();
  await expect(page.getByText(/almeno 10 minuti/)).toBeVisible();
  await sql(`update hobby set open_from = date_trunc('week', open_from)::date where user_id = ${user}`);

  await page.goto("/oggi");
  const card = page.getByRole("region", { name: "Chitarra" });
  await expect(card.getByText("0 min su 3 h questa settimana. Mancano 3 h.")).toBeVisible();
  await shot(page, "63-oggi-hobby");
  const order = await page.getByRole("heading", { level: 2 }).allTextContents();
  expect(order.indexOf("Da chiudere entro stasera")).toBeLessThan(order.indexOf("Chitarra"));
  await card.getByRole("button", { name: "Inizia Chitarra" }).click();
  await expect(page.getByRole("button", { name: "Metti in pausa" })).toBeVisible();
  await expect(nav).toHaveCount(0);
  await sql(`update hobby_session set running_since = now() - interval '3 hours' where user_id = ${user}`);
  await page.reload();
  await page.getByRole("button", { name: "Ho finito per oggi" }).click();
  await expect(page.getByText("Settimana chiusa: 3 h su 3 h.")).toBeVisible();
  await page.getByRole("link", { name: "Ho raggiunto la tappa" }).click();
  await page.getByRole("button", { name: "Tappa raggiunta" }).click();
  await page.getByRole("button", { name: /Tocca ancora/ }).click();
  await expect(page.getByText(/^Chiusa /)).toBeVisible();
  await expect(page.getByText("Serie di 1 settimana.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await shot(page, "64-tappe");
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(nav.getByText("Impostazioni")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/65-computer.png` });
});

test("solo un hobby a ore: niente studio, e si comincia subito", async ({ page }) => {
  await login(page, "sololibero@example.com");
  await page.getByLabel(/^Studio/).uncheck();
  await page.getByLabel(/^Hobby/).check();
  await page.getByLabel("Ho almeno 18 anni").check();
  await page.getByRole("button", { name: "Continua" }).click();
  await page.getByLabel("Che hobby è?").fill("Disegno");
  await page.getByLabel("Voglio solo dedicargli delle ore").check();
  await expect(page.getByLabel(/Dove vuoi arrivare/)).toHaveCount(0);
  await page.getByRole("button", { name: "Comincia" }).click();
  await page.getByRole("button", { name: "Inizia adesso" }).click();
  await expect(page.getByRole("button", { name: "Ho finito per oggi" })).toBeVisible();
  await page.goto("/oggi");
  await expect(page.getByRole("button", { name: "Torna a Disegno" })).toBeVisible();
});

test("riepilogo della settimana: cosa regge, cosa molla e il taglio con un tocco", async ({ page }) => {
  const email = "settimana@example.com";
  const user = `(select id from "user" where email = '${email}')`;
  const monday = "date_trunc('week', current_date)::date";
  await withPlan(page, email);
  await page.goto("/settimana");
  await expect(page.getByText(/Il primo riepilogo arriva lunedì/)).toBeVisible();

  await sql(`insert into day_log (user_id, day, outcome, streak_before, open) select ${user}, ${monday} - n, 'tenuto', 0, 0 from generate_series(1, 14) n`);
  await sql(`insert into area (user_id, kind, days, time, minutes, open_from) values (${user}, 'palestra', '[0,2,4]', '23:59', 60, current_date)`);
  await sql(`insert into activity (id, user_id, kind, day, minutes, status, seconds) select 'sett-' || w || g, ${user}, 'palestra', ${monday} - 7 * w + g, 60, case when g = 2 then 'saltato' else 'fatto' end, case when g = 2 then 0 else 3600 end from generate_series(1, 2) w, unnest(array[0, 2, 4]) g`);
  await sql(`insert into hobby (id, user_id, name, weekly, open_from) values ('sett-chitarra', ${user}, 'Chitarra classica', 180, ${monday})`);
  await sql(`insert into hobby_week (hobby_id, week, target, minutes) values ('sett-chitarra', ${monday} - 7, 180, 200)`);

  await page.goto("/oggi");
  await page.getByRole("link", { name: "Settimana", exact: true }).click();
  await expect(page.getByText("Hai retto lo studio e Chitarra classica. Hai tenuto a metà la palestra.")).toBeVisible();
  await expect(page.getByText("2 allenamenti fatti, 1 saltato.")).toBeVisible();
  await expect(page.getByText(/il giorno che salti di più è il mercoledì/)).toBeVisible();
  await shot(page, "70-settimana");
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.getByRole("button", { name: "Togli il mercoledì" }).click();
  await page.getByRole("button", { name: /Tocca ancora/ }).click();
  await expect(page.getByRole("button", { name: /Togli|Tocca ancora/ })).toHaveCount(0);
  await expect(page.getByText(/Per ora niente/)).toBeVisible();
  expect((await sql(`select days from area where user_id = ${user}`)).rows[0].days).toEqual([0, 4]);
});
