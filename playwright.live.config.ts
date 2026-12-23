import { defineConfig, devices } from "@playwright/test";

/** Controlli in sola lettura sul sito pubblicato: non creano account e non toccano i dati. */
const italian = { locale: "it-IT", timezoneId: "Europe/Rome" };

export default defineConfig({
  testDir: "live",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 1, // la rete vera può avere un singhiozzo: due fallimenti di fila sono un guasto
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: process.env.LIVE_URL ?? "https://lock-in-seven-zeta.vercel.app" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"], ...italian } },
    { name: "iphone", use: { ...devices["iPhone 15"], ...italian } },
  ],
});
