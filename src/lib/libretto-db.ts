import "server-only";
import { and, asc, count, desc, eq, gte, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { db, exam, profile, type Tx } from "@/db";
import { UserError } from "./errors";
import type { Passed } from "./libretto";
import { addDays, type Day } from "./time";

/** Il database è gratuito e condiviso: nessuno deve poterlo riempire da solo. */
const MAX_OPEN = 30;
const MAX_EXAMS = 60;
/** Dopo un mese la domanda sparisce da Oggi: resta nella pagina Esami. */
const ASK_DAYS = 30;

/** Controlla i limiti tenendo fermo il profilo, così due richieste insieme non li superano. */
export async function checkRoom(tx: Tx, userId: string, open: boolean) {
  await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, userId)).for("update");
  const [have] = await tx
    .select({ all: count(), passed: count(exam.outcome) })
    .from(exam)
    .where(eq(exam.userId, userId));
  if (have!.all >= MAX_EXAMS) throw new UserError(`Hai già ${MAX_EXAMS} esami. Elimina quelli che non ti servono più.`);
  if (open && have!.all - have!.passed >= MAX_OPEN) throw new UserError(`Hai già ${MAX_OPEN} esami da dare. Elimina quelli che non ti servono più.`);
}

export async function saveResult(userId: string, examId: string, today: Day, result: Passed) {
  const mine = and(eq(exam.id, examId), eq(exam.userId, userId));
  // La data si controlla nella scrittura: intanto un'altra pagina può aver spostato l'esame.
  const saved = await db.update(exam).set(result).where(and(mine, lte(exam.date, today))).returning({ id: exam.id });
  if (saved.length) return;
  const [e] = await db.select({ id: exam.id }).from(exam).where(mine);
  if (!e) throw new UserError("Esame non trovato.", 404);
  throw new UserError("Questo esame non c'è ancora stato.");
}

export async function clearResult(userId: string, examId: string) {
  await db.update(exam).set({ outcome: null, grade: null, laude: false }).where(and(eq(exam.id, examId), eq(exam.userId, userId)));
}

export async function addPassed(userId: string, data: { name: string; date: Day } & Passed) {
  await db.transaction(async (tx) => {
    await checkRoom(tx, userId, false);
    await tx.insert(exam).values({ userId, ...data });
  });
}

/** Gli esami superati, dal più recente. */
export async function loadLibretto(userId: string) {
  const rows = await db
    .select({ id: exam.id, name: exam.name, date: exam.date, outcome: exam.outcome, grade: exam.grade, laude: exam.laude, cfu: exam.cfu })
    .from(exam)
    .where(and(eq(exam.userId, userId), isNotNull(exam.outcome)))
    .orderBy(desc(exam.date), asc(exam.name));
  return rows.map((r) => ({ ...r, outcome: r.outcome!, cfu: r.cfu ?? 0 }));
}

/** Esami dati da poco di cui non si sa ancora com'è andata. */
export async function awaitingResult(userId: string, today: Day) {
  return db
    .select({ id: exam.id, name: exam.name })
    .from(exam)
    .where(and(eq(exam.userId, userId), isNull(exam.outcome), lt(exam.date, today), gte(exam.date, addDays(today, -ASK_DAYS))))
    .orderBy(desc(exam.date));
}
