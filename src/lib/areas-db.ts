import "server-only";
import { and, asc, desc, eq, gte, isNotNull, lt, lte } from "drizzle-orm";
import { activity, area, db, exam, pause, type AreaKind } from "@/db";
import { areaToday, closeArea, EXAM_WINDOW, shortMinutes, shortSets } from "./areas";
import { MAX_SETS, missingSets, nextWorkout, startLog, type LoggedSet, type PastWorkout, type Workout } from "./gym";
import { UserError } from "./errors";
import { requiredSeconds } from "./streak";
import { elapsedSeconds } from "./study";
import { stopStudyTimers } from "./timers";
import { addDays, daysBetween, type Day } from "./time";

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
  const [next, near] = await Promise.all([a.sheet ? lastWorkout(db, userId, kind).then((last) => nextWorkout(a.sheet, last)) : null, nearExam(db, userId, today)]);
  const state = areaToday(a, today);
  return {
    ...a,
    next,
    /** L'esame per cui gli allenamenti sono più corti, se ce n'è uno vicino. */
    near,
    todayMinutes: near ? shortMinutes(a.minutes) : a.minutes,
    state: near?.daysLeft === 0 && state !== "riposo" ? ("esame" as const) : state,
    activity: rows.find((r) => r.day === today) ?? null,
    late,
  };
}

async function nearExam(tx: Pick<typeof db, "select">, userId: string, today: Day) {
  const [e] = await tx
    .select({ name: exam.name, date: exam.date })
    .from(exam)
    .where(and(eq(exam.userId, userId), gte(exam.date, today), lte(exam.date, addDays(today, EXAM_WINDOW))))
    .orderBy(asc(exam.date))
    .limit(1);
  return e ? { name: e.name, daysLeft: daysBetween(today, e.date) } : null;
}

async function lastWorkout(tx: Pick<typeof db, "select">, userId: string, kind: AreaKind) {
  const [last] = await tx
    .select({ workout: activity.workout })
    .from(activity)
    .where(and(eq(activity.userId, userId), eq(activity.kind, kind), eq(activity.status, "fatto"), isNotNull(activity.workout)))
    .orderBy(desc(activity.day))
    .limit(1);
  return last?.workout ?? null;
}

/** Gli allenamenti chiusi con le serie segnate, dal più recente. */
export async function pastWorkouts(userId: string, kind: AreaKind, limit = 100): Promise<PastWorkout[]> {
  const rows = await db
    .select({ day: activity.day, log: activity.log })
    .from(activity)
    .where(and(eq(activity.userId, userId), eq(activity.kind, kind), eq(activity.status, "fatto"), isNotNull(activity.log)))
    .orderBy(desc(activity.day))
    .limit(limit);
  return rows.map((r) => ({ day: r.day, log: r.log! }));
}

export async function saveSheet(userId: string, kind: AreaKind, sheet: Workout[] | null) {
  const [saved] = await db.update(area).set({ sheet }).where(and(eq(area.userId, userId), eq(area.kind, kind))).returning({ kind: area.kind });
  if (!saved) throw new UserError("Prima scegli i giorni.");
}

/** Segna o toglie una serie. `count` è quante ne vedeva chi ha premuto: un doppio tocco non ne segna due. */
async function changeSets(userId: string, id: string, index: number, count: number, change: (done: LoggedSet[]) => LoggedSet[]) {
  await db.transaction(async (tx) => {
    const own = and(eq(activity.id, id), eq(activity.userId, userId));
    const [row] = await tx.select().from(activity).where(own).for("update");
    if (!row) throw new UserError("Allenamento non trovato.", 404);
    if (row.status !== "attiva") throw new UserError("Questo allenamento è già chiuso.");
    const exercise = row.log?.[index];
    if (!exercise) throw new UserError("Esercizio non trovato.", 404);
    if (exercise.done.length !== count) return;
    const log = row.log!.map((e, i) => (i === index ? { ...e, done: change(e.done) } : e));
    await tx.update(activity).set({ log }).where(own);
  });
}

export const addSet = (userId: string, id: string, index: number, count: number, set: LoggedSet) =>
  changeSets(userId, id, index, count, (done) => {
    if (done.length >= MAX_SETS) throw new UserError(`Al massimo ${MAX_SETS} serie per esercizio.`);
    return [...done, set];
  });

export const removeSet = (userId: string, id: string, index: number, count: number) => changeSets(userId, id, index, count, (done) => done.slice(0, -1));

async function closeDays(userId: string, kind: AreaKind, today: Day, now: Date) {
  return db.transaction(async (tx) => {
    const own = and(eq(area.userId, userId), eq(area.kind, kind));
    const [a] = await tx.select().from(area).where(own).for("update");
    if (!a || a.openFrom >= today) return a;
    const rows = await tx.select().from(activity).where(and(eq(activity.userId, userId), eq(activity.kind, kind), gte(activity.day, a.openFrom)));
    const live = rows.find((r) => r.status === "attiva" && r.day < today && now.getTime() - r.startedAt.getTime() < LATE_FINISH);
    const pauses = await tx.select({ from: pause.from, to: pause.to }).from(pause).where(eq(pause.userId, userId));
    // Il giorno dell'esame nessuno deve allenarsi: vale come una pausa.
    const exams = await tx.select({ date: exam.date }).from(exam).where(and(eq(exam.userId, userId), gte(exam.date, a.openFrom), lt(exam.date, today)));
    pauses.push(...exams.map((e) => ({ from: e.date, to: e.date })));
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
    const near = await nearExam(tx, userId, today);
    const workout = nextWorkout(a.sheet, a.sheet ? await lastWorkout(tx, userId, kind) : null);
    const [created] = await tx
      .insert(activity)
      .values({ userId, kind, day: today, minutes: near ? shortMinutes(a.minutes) : a.minutes, runningSince: new Date(), ...(workout && { workout: workout.name, log: startLog(near ? { ...workout, exercises: shortSets(workout.exercises) } : workout) }) })
      .returning({ id: activity.id });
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
  const missing = missingSets(row.log);
  if (missing) throw new UserError(missing === 1 ? "Manca una serie da segnare." : `Mancano ${missing} serie da segnare.`);
  await db
    .update(activity)
    .set({ status: "fatto", seconds, runningSince: null, endedAt: new Date() })
    .where(and(eq(activity.id, id), eq(activity.status, "attiva")));
}
