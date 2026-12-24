import { defineConfig } from "@playwright/test";
import { TEST_DATABASE_URL } from "./tests/db/env";

const PORT = 3100;
const env = {
  DATABASE_URL: TEST_DATABASE_URL,
  BETTER_AUTH_SECRET: "solo-per-i-test-solo-per-i-test-1234",
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  LOCKIN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  GOOGLE_CLIENT_ID: "client-di-prova",
  GOOGLE_CLIENT_SECRET: "segreto-di-prova",
  OWNER_EMAIL: "capo@example.com",
  LOCKIN_FAKE_AI: "1",
  LOCKIN_MAIL_DIR: ".dev/mail-test",
};

// Dopo le 23 il piano non mette più niente per oggi, e le prove che studiano "oggi" fallirebbero.
// Il browser sta quindi in un fuso dove adesso è mattina, con la stessa data di UTC.
const offset = Math.max(-12, 9 - new Date().getUTCHours());
const timezoneId = `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  use: { baseURL: env.BETTER_AUTH_URL, locale: "it-IT", timezoneId, viewport: { width: 390, height: 844 } },
  globalSetup: "./tests/db/migrate.ts",
  webServer: { command: `npm run build && npx next start -p ${PORT}`, url: env.BETTER_AUTH_URL, env, timeout: 180_000, reuseExistingServer: !process.env.CI },
});
