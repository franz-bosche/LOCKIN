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

/** Utente con profilo completo e giorni passati già chiusi, oppure null se manca il profilo. */
export const findMember = cache(async (userId: string) => {
  const [found] = await db.select().from(profile).where(eq(profile.userId, userId));
  if (!found) return null;
  const now = localNow(new Date(), found.timeZone);
  const current = found.openFrom < now.day ? await closeUserDays(userId, now.day) : found;
  return { profile: current ?? found, today: now.day, minutes: now.minutes };
});

/** Utente con profilo completo e giorni passati già chiusi. Ogni pagina e azione dell'app parte da qui. */
export const requireMember = cache(async () => {
  const user = await requireUser();
  const member = await findMember(user.id);
  if (!member) redirect("/benvenuto");
  return { user, ...member };
});
