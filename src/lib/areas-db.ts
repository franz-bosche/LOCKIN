import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { activity, area, db, pause, type AreaKind } from "@/db";
import { areaToday, closeArea } from "./areas";
import { UserError } from "./errors";
import { requiredSeconds } from "./streak";
import { elapsedSeconds } from "./study";
import { stopStudyTimers } from "./timers";
import type { Day } from "./time";

/** Un allenamento iniziato la sera può finire dopo mezzanotte: per qualche ora il suo giorno resta aperto. */
const LATE_FINISH = 6 * 3600_000;

/** Un ambito con i giorni passati già chiusi e quello che c'è oggi. Null se l'utente non l'ha attivato. */
export async function loadArea(userId: string, kind: AreaKind, today: Day, now = new Date()) {
  const own = and(eq(area.userId, userId), eq(area.kind, kind));
  let [a] = await db.select().from(area).where(own);
  if (!a) return null;
  if (a.openFrom < today) a = (await closeDays(userId, kind, today, now)) ?? a;
  const rows = await db
    .select()
    .from(activity)
    .where(and(eq(activity.userId, userId), eq(activity.kind, kind), gte(activity.day, a.openFrom < today ? a.openFrom : today)));
  const late = rows.find((r) => r.day < today && r.status === "attiva") ?? null;
  return { ...a, state: areaToday(a, today), activity: rows.find((r) => r.day === today) ?? null, late };
}

async function closeDays(userId: string, kind: AreaKind, today: Day, now: Date) {
  return db.transaction(async (tx) => {
    const own = and(eq(area.userId, userId), eq(area.kind, kind));
    const [a] = await tx.select().from(area).where(own).for("update");
    if (!a || a.openFrom >= today) return a;
    const rows = await tx.select().from(activity).where(and(eq(activity.userId, userId), eq(activity.kind, kind), gte(activity.day, a.openFrom)));
    const live = rows.find((r) => r.status === "attiva" && r.day < today && now.getTime() - r.startedAt.getTime() < LATE_FINISH);
    const pauses = await tx.select().from(pause).where(eq(pause.userId, userId));
    const { missed, ...next } = closeArea({ ...a, today: live?.day ?? today, done: rows.filter((r) => r.status === "fatto").map((r) => r.day), pauses });
    if (missed.length)
      await tx
        .insert(activity)
        .values(missed.map((day) => ({ userId, kind, day, minutes: a.minutes, status: "saltato" as const })))
        .onConflictDoUpdate({ target: [activity.userId, activity.kind, activity.day], set: { status: "saltato", runningSince: null } });
    const [updated] = await tx.update(area).set(next).where(own).returning();
    return updated;
  });
}

export async function ownActivity(userId: string, id: string) {
  const [row] = await db.select().from(activity).where(and(eq(activity.id, id), eq(activity.userId, userId)));
  if (!row) throw new UserError("Allenamento non trovato.", 404);
  return row;
}

/** Apre l'impegno di oggi, o riprende quello già aperto. */
export async function startActivity(userId: string, kind: AreaKind, today: Day) {
  const current = await loadArea(userId, kind, today);
  if (!current) throw new UserError("Prima scegli i giorni.");
  if (current.late) return current.late.id;
  return db.transaction(async (tx) => {
    const own = and(eq(area.userId, userId), eq(area.kind, kind));
    const [a] = await tx.select().from(area).where(own).for("update");
    if (!a) throw new UserError("Prima scegli i giorni.");
    const [open] = await tx.select().from(activity).where(and(eq(activity.userId, userId), eq(activity.kind, kind), eq(activity.day, today)));
    if (open) return open.id;
    if (areaToday(a, today) === "riposo") throw new UserError("Oggi è riposo. Serve anche quello.");
    await stopStudyTimers(tx, userId);
    if (a.openFrom > today) await tx.update(area).set({ openFrom: today }).where(own);
    const [created] = await tx.insert(activity).values({ userId, kind, day: today, minutes: a.minutes, runningSince: new Date() }).returning({ id: activity.id });
    return created!.id;
  });
}

export async function setActivityRunning(userId: string, id: string, running: boolean) {
  const row = await ownActivity(userId, id);
  if (row.status !== "attiva" || Boolean(row.runningSince) === running) return;
  if (running) await stopStudyTimers(db, userId);
  await db
    .update(activity)
    .set(running ? { runningSince: new Date() } : { seconds: elapsedSeconds(row), runningSince: null })
    .where(and(eq(activity.id, id), eq(activity.status, "attiva")));
}

export async function finishActivity(userId: string, id: string) {
  const row = await ownActivity(userId, id);
  if (row.status === "fatto") return;
  if (row.status === "saltato") throw new UserError("Quel giorno è già chiuso.");
  const seconds = elapsedSeconds(row);
  if (seconds < requiredSeconds(row.minutes, false)) throw new UserError("È troppo presto per chiuderlo.");
  await db
    .update(activity)
    .set({ status: "fatto", seconds, runningSince: null, endedAt: new Date() })
    .where(and(eq(activity.id, id), eq(activity.status, "attiva")));
}
