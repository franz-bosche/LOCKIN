import { expect, test } from "@playwright/test";

/** Il secondo indirizzo che Vercel dà alla produzione. */
const OTHER = process.env.LIVE_OTHER_URL ?? "https://lock-in-bboo3.vercel.app";

test("la pagina iniziale si apre senza errori", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  expect((await page.goto("/"))!.status()).toBe(200);
  await expect(page.getByRole("button", { name: "Entra con Google" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Come trattiamo i tuoi dati" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading").first()).toBeVisible();
  expect(errors).toEqual([]);
});

// Prima di aprire Google il sito salva la richiesta nel database: se il database è giù, questo test fallisce.
test("il login arriva a Google e Google accetta l'indirizzo", async ({ page, baseURL }) => {
  await page.goto("/");
  const asking = page.waitForRequest((r) => r.url().startsWith("https://accounts.google.com/"));
  await page.getByRole("button", { name: "Entra con Google" }).click();
  const asked = new URL((await asking).url());
  expect(asked.searchParams.get("redirect_uri")).toBe(`${baseURL}/api/auth/callback/google`);
  // Google apre la scelta dell'account solo se riconosce sia l'app sia l'indirizzo.
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/.*signin\/identifier/);

  // Controprova: con un indirizzo mai registrato deve aprire la pagina d'errore.
  asked.searchParams.set("redirect_uri", "https://sbagliato.example/api/auth/callback/google");
  await page.goto(asked.href);
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/signin\/oauth\/error/);
});

test("dall'altro indirizzo non si resta bloccati", async ({ request, baseURL }) => {
  const r = await request.get(`${OTHER}/`, { maxRedirects: 0 });
  expect([302, 307]).toContain(r.status());
  // Chi non è del team vede prima l'accesso di Vercel, che protegge quell'indirizzo.
  expect([new URL(baseURL!).hostname, "vercel.com"]).toContain(new URL(r.headers().location).hostname);
});

test("senza accesso non si vede niente di privato", async ({ page, request }) => {
  for (const path of ["/oggi", "/esami", "/impostazioni"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
  expect((await request.post("/api/ai/prepara", { data: { topicId: "x" } })).status()).toBe(401);
  expect((await request.post("/api/tick")).status()).toBe(404);
});

test("si può installare", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.start_url).toBe("/oggi");
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  const worker = await request.get("/sw.js");
  expect(worker.ok()).toBe(true);
  expect(worker.headers()["cache-control"]).toContain("no-cache");
  await page.goto("/");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});
