import "server-only";
import { and, eq, inArray, lte } from "drizzle-orm";
import { db, dayLog, exam, pause, profile, task } from "@/db";
import { closeDays } from "./streak";
import { fitToday } from "./study";
import type { Day } from "./time";

/** Chiude i giorni passati. Il blocco sul profilo evita che pagina e controllo periodico lo facciano due volte. */
export async function closeUserDays(userId: string, today: Day) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(profile).where(eq(profile.userId, userId)).for("update");
    if (!p || p.openFrom >= today) return p;

    const rows = await tx
      .select({
        id: task.id,
        day: task.day,
        status: task.status,
        suspendedOn: task.suspendedOn,
        carried: task.carried,
        examDate: exam.date,
      })
      .from(task)
      .innerJoin(exam, eq(exam.id, task.examId))
      .where(and(eq(task.userId, userId), inArray(task.status, ["da_fare", "sospeso", "fatto"]), lte(task.day, today)));
    const pauses = await tx.select().from(pause).where(eq(pause.userId, userId));

    const r = closeDays({ from: p.openFrom, today, tasks: rows, pauses, streak: p.streak, best: p.best });
    if (r.results.length) {
      await tx.insert(dayLog).values(r.results.map((d) => ({ userId, ...d }))).onConflictDoNothing();
    }
    for (const t of r.changed) {
      await tx.update(task).set({ day: t.day, status: t.status, carried: t.carried }).where(eq(task.id, t.id));
    }
    // In pausa gli impegni aspettano fermi: si sistemano al ritorno.
    if (r.changed.length && !pauses.some((x) => x.from <= today && today <= x.to)) await fitToday(tx, { userId, today, minutes: 0, weekly: p.weekly });
    const [updated] = await tx
      .update(profile)
      .set({ streak: r.streak, best: r.best, openFrom: today })
      .where(eq(profile.userId, userId))
      .returning();
    return updated;
  });
}
