import "server-only";
import { eq } from "drizzle-orm";
import { sendNotification } from "web-push";
import { db, pushSubscription } from "@/db";

export const pushEnabled = Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

/** Servizi push dei browser. L'indirizzo arriva dal client: senza questo elenco il server chiamerebbe qualsiasi URL. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/, /\.push\.services\.mozilla\.com$/];
export function isPushEndpoint(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((h) => h.test(url.hostname));
}

/** Manda a tutti i dispositivi e dimentica quelli che non esistono più. Restituisce quanti l'hanno ricevuta. */
export async function pushTo(userId: string, message: { title: string; body: string; url: string; key: string }) {
  if (!pushEnabled) return 0;
  const devices = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
  const sent = await Promise.all(
    devices.map(async (d) => {
      try {
        await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(message), {
          TTL: 3600,
          urgency: "high",
          timeout: 10_000,
          vapidDetails: {
            subject: process.env.VAPID_SUBJECT!,
            publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
            privateKey: process.env.VAPID_PRIVATE_KEY!,
          },
        });
        return 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.delete(pushSubscription).where(eq(pushSubscription.endpoint, d.endpoint));
        else console.error("push fallita", status ?? "rete");
        return 0;
      }
    }),
  );
  return sent.reduce<number>((a, b) => a + b, 0);
}
