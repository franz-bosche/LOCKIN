import "server-only";
import { and, asc, eq, gte, inArray, isNull } from "drizzle-orm";
import { area, db, exam, hobby, hobbySession, hobbyWeek, pause, profile } from "@/db";
import { UserError } from "./errors";
import { closeWeeks, currentStage, monday, nearExam, STAGE_MINUTES, weekTarget, type Stage } from "./hobby";
import { elapsedSeconds } from "./study";
import { stopTimers } from "./timers";
import { addDays, type Day } from "./time";

type Reader = Pick<typeof db, "select">;
export const MAX_AREAS = 3;

/** Quante cose sta tenendo sotto controllo. Lo studio conta solo se c'è un esame in arrivo. */
export async function countAreas(tx: Reader, userId: string, today: Day) {
  const [exams, areas, hobbies] = await Promise.all([
    tx.select({ id: exam.id }).from(exam).where(and(eq(exam.userId, userId), gte(exam.date, today))).limit(1),
    tx.select({ kind: area.kind }).from(area).where(eq(area.userId, userId)),
    tx.select({ id: hobby.id }).from(hobby).where(and(eq(hobby.userId, userId), isNull(hobby.finishedOn))),
  ]);
  return exams.length + areas.length + hobbies.length;
}
export const FULL = `Hai già ${MAX_AREAS} cose attive. Togline una prima: chi segue tutto non finisce niente.`;

export async function createHobby(userId: string, today: Day, data: { name: string; goal: string | null; deadline: Day | null; weekly: number }) {
  return db.transaction(async (tx) => {
    await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, userId)).for("update");
    if ((await countAreas(tx, userId, today)) >= MAX_AREAS) throw new UserError(FULL);
    const [created] = await tx.insert(hobby).values({ userId, ...data, openFrom: today }).returning({ id: hobby.id });
    return created!.id;
  });
}

/** Esami e pause che cambiano quanto serve in una settimana. */
async function context(tx: Reader, userId: string, from: Day) {
  const [exams, pauses] = await Promise.all([
    tx.select({ date: exam.date }).from(exam).where(and(eq(exam.userId, userId), gte(exam.date, monday(from)))),
    tx.select({ from: pause.from, to: pause.to }).from(pause).where(and(eq(pause.userId, userId), gte(pause.to, monday(from)))),
  ]);
  return { exams: exams.map((e) => e.date), pauses };
}

const sessionsFrom = (tx: Reader, hobbyIds: string[], from: Day) =>
  tx.select().from(hobbySession).where(and(inArray(hobbySession.hobbyId, hobbyIds), gte(hobbySession.day, monday(from)))).orderBy(asc(hobbySession.createdAt));

async function closeHobby(userId: string, id: string, today: Day) {
  await db.transaction(async (tx) => {
    const [h] = await tx.select().from(hobby).where(eq(hobby.id, id)).for("update");
    if (!h || h.finishedOn || h.openFrom >= monday(today)) return;
    const [around, sessions] = [await context(tx, userId, h.openFrom), await sessionsFrom(tx, [id], h.openFrom)];
    const { weeks, ...next } = closeWeeks({ ...h, ...around, from: h.openFrom, today, done: sessions.map((s) => ({ day: s.day, seconds: elapsedSeconds(s) })) });
    if (weeks.length) await tx.insert(hobbyWeek).values(weeks.map((w) => ({ hobbyId: id, ...w }))).onConflictDoNothing();
    await tx.update(hobby).set(next).where(eq(hobby.id, id));
  });
}

/** Gli hobby dell'utente, con le settimane passate già chiuse e il punto su quella in corso. */
export async function loadHobbies(userId: string, today: Day) {
  let rows = await db.select().from(hobby).where(eq(hobby.userId, userId)).orderBy(asc(hobby.createdAt));
  const week = monday(today);
  const late = rows.filter((h) => !h.finishedOn && h.openFrom < week);
  if (late.length) {
    for (const h of late) await closeHobby(userId, h.id, today);
    rows = await db.select().from(hobby).where(eq(hobby.userId, userId)).orderBy(asc(hobby.createdAt));
  }
  if (!rows.length) return [];
  const [around, sessions] = await Promise.all([context(db, userId, week), sessionsFrom(db, rows.map((h) => h.id), addDays(week, -7))]);
  return rows.map((h) => {
    const mine = sessions.filter((s) => s.hobbyId === h.id);
    const target = weekTarget(week, { weekly: h.weekly, from: h.openFrom, ...around });
    const done = Math.floor(mine.filter((s) => s.day >= week).reduce((n, s) => n + elapsedSeconds(s), 0) / 60);
    return {
      ...h,
      target,
      done,
      missing: h.finishedOn ? 0 : Math.max(0, target - done),
      short: nearExam(week, around.exams),
      stage: currentStage(h.stages),
      open: mine.find((s) => s.status === "attiva" && s.day === today) ?? null,
    };
  });
}
export type HobbyNow = Awaited<ReturnType<typeof loadHobbies>>[number];

export async function ownHobby(userId: string, id: string) {
  const [h] = await db.select().from(hobby).where(and(eq(hobby.id, id), eq(hobby.userId, userId)));
  if (!h) throw new UserError("Hobby non trovato.", 404);
  return h;
}

/** Minuti di timer per tappa, e in tutto. */
export async function hobbyTime(hobbyId: string) {
  const rows = await db.select().from(hobbySession).where(eq(hobbySession.hobbyId, hobbyId));
  const minutes = (list: typeof rows) => Math.floor(list.reduce((n, s) => n + elapsedSeconds(s), 0) / 60);
  return { total: minutes(rows), on: (stage: string) => minutes(rows.filter((s) => s.stage === stage)) };
}

export async function ownHobbySession(userId: string, id: string) {
  const [row] = await db
    .select({ session: hobbySession, hobby })
    .from(hobbySession)
    .innerJoin(hobby, eq(hobby.id, hobbySession.hobbyId))
    .where(and(eq(hobbySession.id, id), eq(hobbySession.userId, userId)));
  if (!row) throw new UserError("Sessione non trovata.", 404);
  return row;
}

/** Apre una sessione, o riprende quella di oggi. Una rimasta aperta da un altro giorno si chiude con il tempo che ha. */
export async function startHobby(userId: string, id: string, today: Day) {
  return db.transaction(async (tx) => {
    const [h] = await tx.select().from(hobby).where(and(eq(hobby.id, id), eq(hobby.userId, userId))).for("update");
    if (!h) throw new UserError("Hobby non trovato.", 404);
    if (h.finishedOn) throw new UserError("Questo traguardo è già raggiunto.");
    const stage = currentStage(h.stages)?.title ?? null;
    if (h.goal && !stage) throw new UserError("Prima dividi il traguardo in tappe.");
    const [open] = await tx.select().from(hobbySession).where(and(eq(hobbySession.hobbyId, id), eq(hobbySession.status, "attiva")));
    if (open?.day === today && open.stage === stage) return open.id;
    await stopTimers(tx, userId);
    if (open) await tx.update(hobbySession).set({ status: "fatto" }).where(eq(hobbySession.id, open.id));
    const [created] = await tx.insert(hobbySession).values({ userId, hobbyId: id, day: today, stage, runningSince: new Date() }).returning({ id: hobbySession.id });
    return created!.id;
  });
}

export async function setHobbyRunning(userId: string, id: string, running: boolean) {
  const { session: s } = await ownHobbySession(userId, id);
  if (s.status !== "attiva" || Boolean(s.runningSince) === running) return;
  if (running) await stopTimers(db, userId);
  await db
    .update(hobbySession)
    .set(running ? { runningSince: new Date() } : { seconds: elapsedSeconds(s), runningSince: null })
    .where(and(eq(hobbySession.id, id), eq(hobbySession.status, "attiva")));
}

export async function finishHobbySession(userId: string, id: string) {
  const { session: s } = await ownHobbySession(userId, id);
  await db
    .update(hobbySession)
    .set({ status: "fatto", seconds: elapsedSeconds(s), runningSince: null })
    .where(and(eq(hobbySession.id, id), eq(hobbySession.status, "attiva")));
}

/** Sostituisce le tappe ancora da fare. Quelle chiuse restano. */
export async function saveStages(userId: string, id: string, stages: Stage[]) {
  await db.transaction(async (tx) => {
    const [h] = await tx.select().from(hobby).where(and(eq(hobby.id, id), eq(hobby.userId, userId))).for("update");
    if (!h?.goal) throw new UserError("Traguardo non trovato.", 404);
    if (h.finishedOn) throw new UserError("Questo traguardo è già raggiunto.");
    const done = (h.stages ?? []).filter((s) => s.doneOn);
    const again = stages.find((s) => done.some((d) => d.title.toLowerCase() === s.title.toLowerCase()));
    if (again) throw new UserError(`"${again.title}" l'hai già chiusa.`);
    await tx.update(hobby).set({ stages: [...done, ...stages] }).where(eq(hobby.id, id));
  });
}

/** Chiude la tappa in corso. `title` è quella che vedeva chi ha premuto: un doppio tocco non ne chiude due. */
export async function closeStage(userId: string, id: string, title: string, today: Day) {
  const { on } = await hobbyTime((await ownHobby(userId, id)).id);
  await db.transaction(async (tx) => {
    const [h] = await tx.select().from(hobby).where(and(eq(hobby.id, id), eq(hobby.userId, userId))).for("update");
    const current = currentStage(h?.stages ?? null);
    if (!h || current?.title !== title) return;
    if (on(title) < STAGE_MINUTES) throw new UserError(`Prima lavoraci almeno ${STAGE_MINUTES} minuti con il timer.`);
    const stages = h.stages!.map((s) => (s === current ? { ...s, doneOn: today } : s));
    const finished = !currentStage(stages);
    // Una sessione aperta su questa tappa finisce qui: la prossima parte con la tappa nuova.
    await stopTimers(tx, userId);
    await tx.update(hobbySession).set({ status: "fatto" }).where(and(eq(hobbySession.hobbyId, id), eq(hobbySession.status, "attiva")));
    await tx.update(hobby).set({ stages, ...(finished && { finishedOn: today }) }).where(eq(hobby.id, id));
  });
}
