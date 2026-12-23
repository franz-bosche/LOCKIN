import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins/magic-link";
import * as schema from "@/db/schema";
import { db } from "@/db";
import { baseUrl, emailEnabled, googleEnabled } from "./env";
import { sendMail } from "./notify/email";

export const auth = betterAuth({
  appName: "Lock In",
  baseURL: baseUrl(),
  database: drizzleAdapter(db, { provider: "pg", schema }),
  socialProviders: googleEnabled
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!, prompt: "select_account" } }
    : {},
  rateLimit: { storage: "database" },
  plugins: [
    ...(emailEnabled
      ? [
          magicLink({
            expiresIn: 60 * 15,
            storeToken: "hashed",
            sendMagicLink: async ({ email, url }) =>
              sendMail({
                to: email,
                subject: "Entra in Lock In",
                text: "Il link vale 15 minuti e funziona una volta sola.",
                action: { label: "Entra", url },
                footer: "Se non l'hai chiesto tu, ignora questa email.",
              }),
          }),
        ]
      : []),
    nextCookies(),
  ],
});
