import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, profile } from "@/db";
import { auth } from "./auth";
import { closeUserDays } from "./days";
import { localNow } from "./time";

export const getUser = cache(async () => (await auth.api.getSession({ headers: await headers() }))?.user ?? null);

export async function requireUser() {
  return (await getUser()) ?? redirect("/");
}

/** Utente con profilo completo e giorni passati già chiusi. Ogni pagina e azione dell'app parte da qui. */
export const requireMember = cache(async () => {
  const user = await requireUser();
  const [found] = await db.select().from(profile).where(eq(profile.userId, user.id));
  if (!found) redirect("/benvenuto");
  const now = localNow(new Date(), found.timeZone);
  const current = found.openFrom < now.day ? await closeUserDays(user.id, now.day) : found;
  return { user, profile: current ?? found, today: now.day, minutes: now.minutes };
});
