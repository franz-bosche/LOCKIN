import { and, eq, gte, inArray } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { db, exam, material, pause, profile, studySession, task, topic, user } from "@/db";
import { closeUserDays } from "@/lib/days";
import { replan, startSession, tasksForToday, type Member } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const m: Member = { userId: "arr", today, minutes: 9 * 60, weekly: Array(7).fill(240) };

async function addExam(name: string, days: number, topics: number, minutes: number) {
  const [e] = await db.insert(exam).values({ userId: m.userId, name, date: addDays(today, days) }).returning();
  const [file] = await db.insert(material).values({ userId: m.userId, examId: e!.id, name: "d.pdf", kind: "pdf", pages: ["1"] }).returning();
  await db.insert(topic).values(Array.from({ length: topics }, (_, i) => ({ userId: m.userId, examId: e!.id, position: i, title: `${name} ${i}`, minutes, source: { materialId: file!.id, from: 1, to: 1 } })));
  return e!.id;
}
const on = async (day: string) => (await tasksForToday(m.userId, day)).reduce((n, t) => n + t.minutes, 0);
/** Ogni argomento resta coperto per intero, tra fatto, oggi e giorni dopo. */
async function covered() {
  const rows = await db.select().from(task).where(and(eq(task.userId, m.userId), eq(task.kind, "studio"), inArray(task.status, ["da_fare", "sospeso", "fatto"])));
  const shares = new Map<string, number>();
  for (const t of rows) shares.set(t.topicId, (shares.get(t.topicId) ?? 0) + t.share);
  const topics = await db.select().from(topic).where(eq(topic.userId, m.userId));
  for (const t of topics) expect(shares.get(t.id) ?? 0).toBeCloseTo(1, 2);
}

beforeEach(async () => {
  await db.delete(user);
  await db.insert(user).values({ id: m.userId, name: "", email: "arr@example.com" });
  await db.insert(profile).values({ userId: m.userId, mainTime: "15:00", weekly: m.weekly, openFrom: today });
});

it("saltare un giorno, o tre, non supera mai le ore di oltre mezz'ora", async () => {
  await addExam("Matematica", 15, 40, 60);
  await addExam("Fisica", 19, 30, 60);
  await replan(m);
  const planned = await on(today);
  expect(planned).toBeGreaterThan(150);
  await closeUserDays(m.userId, addDays(today, 1));
  expect(await on(addDays(today, 1))).toBeLessThanOrEqual(270);
  expect(await on(addDays(today, 1))).toBeGreaterThan(150);
  await covered();
  await closeUserDays(m.userId, addDays(today, 4));
  for (let i = 4; i < 12; i++) expect(await on(addDays(today, i))).toBeLessThanOrEqual(270);
  await covered();
  expect(await db.select().from(task).where(and(eq(task.status, "da_fare"), gte(task.day, addDays(today, 5))))).not.toHaveLength(0);
});

it("ricalcolare sistema anche una giornata già ammucchiata, ma non sotto le ore", async () => {
  const id = await addExam("Matematica", 15, 40, 60);
  await replan(m);
  await db.update(task).set({ day: today, carried: 1 }).where(eq(task.day, addDays(today, 1)));
  expect(await on(today)).toBeGreaterThan(300);
  await replan(m, id);
  const now = await on(today);
  expect(now).toBeLessThanOrEqual(270);
  expect(now).toBeGreaterThan(200);
  await replan(m, id);
  expect(await on(today)).toBe(now);
  await covered();
});

it("chi aveva una sessione resta nello storico; un giorno libero resta libero", async () => {
  const day1 = addDays(today, 1);
  await addExam("Matematica", 15, 20, 60);
  await replan(m);
  const [first] = await tasksForToday(m.userId, today);
  const s = await startSession(m.userId, first!.id);
  await db.update(studySession).set({ status: "rifare", runningSince: null, seconds: 1800 }).where(eq(studySession.id, s));
  const free = m.weekly.map(() => 240);
  free[(new Date(`${day1}T00:00:00Z`).getUTCDay() + 6) % 7] = 0;
  await db.update(profile).set({ weekly: free });
  await closeUserDays(m.userId, day1);
  expect(await on(day1)).toBe(0);
  expect((await db.select().from(studySession))[0]).toMatchObject({ seconds: 1800 });
  await covered();
});

it("in pausa non si tocca niente, al ritorno sì", async () => {
  await addExam("Matematica", 15, 30, 60);
  await replan(m);
  await db.insert(pause).values({ userId: m.userId, from: today, to: addDays(today, 2) });
  const before = await on(today);
  await closeUserDays(m.userId, addDays(today, 1));
  expect(await on(addDays(today, 1))).toBeGreaterThan(before);
  await closeUserDays(m.userId, addDays(today, 3));
  expect(await on(addDays(today, 3))).toBeLessThanOrEqual(270);
  await covered();
});
