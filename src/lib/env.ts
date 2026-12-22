import "server-only";

/** Le scorciatoie per lo sviluppo non si attivano mai su Vercel, nemmeno se la variabile è impostata. */
const local = !process.env.VERCEL;
export const fakeAi = local && process.env.LOCKIN_FAKE_AI === "1";
export const mailDir = local ? process.env.LOCKIN_MAIL_DIR : undefined;

export const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const emailEnabled = Boolean((process.env.RESEND_API_KEY && process.env.EMAIL_FROM) || mailDir);

export function baseUrl() {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  const host =
    process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}
