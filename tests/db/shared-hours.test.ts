import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, exam, material, profile, task, topic, user } from "@/db";
import { replan, studyOverview, type Member } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const m: Member = { userId: "ore", today, minutes: 9 * 60, weekly: Array(7).fill(120) };

async function addExam(name: string, days: number, topics: number, minutes: number) {
  const [e] = await db.insert(exam).values({ userId: m.userId, name, date: addDays(today, days) }).returning();
  const [file] = await db.insert(material).values({ userId: m.userId, examId: e!.id, name: "d.pdf", kind: "pdf", pages: ["1"] }).returning();
  await db.insert(topic).values(
    Array.from({ length: topics }, (_, i) => ({ userId: m.userId, examId: e!.id, position: i, title: `${name} ${i}`, minutes, source: { materialId: file!.id, from: 1, to: 1 } })),
  );
  return e!.id;
}

async function minutesPerDay(examId?: string) {
  const tasks = await db.select().from(task).where(examId ? eq(task.examId, examId) : eq(task.userId, m.userId));
  const days = new Map<string, number>();
  for (const t of tasks) if (t.day > today) days.set(t.day, (days.get(t.day) ?? 0) + t.minutes);
  return [...days].sort().map(([, x]) => x);
}

const missing = async (id: string) => (await db.select().from(exam).where(eq(exam.id, id)))[0]!.missingMinutes;

beforeEach(async () => {
  await db.delete(user);
  await db.insert(user).values({ id: m.userId, name: "", email: "ore@example.com" });
  await db.insert(profile).values({ userId: m.userId, mainTime: "15:00", weekly: m.weekly, openFrom: today });
});

describe("ore divise tra esami", () => {
  it("un esame che non ci sta prende le ore che gli altri non usano", async () => {
    const big = await addExam("Analisi", 16, 45, 80);
    const small = [await addExam("Storia", 40, 3, 40), await addExam("Inglese", 50, 3, 40)];
    await replan(m);
    await replan({ ...m, weekly: Array(7).fill(240) });

    const days = await minutesPerDay(big);
    // Prima si fermava alla sua quota, con ore vuote che nessuno usava.
    expect(days.slice(0, 11).reduce((a, x) => a + x, 0) / 11).toBeGreaterThan(190);
    for (const total of await minutesPerDay()) expect(total).toBeLessThanOrEqual(240);
    for (const id of small) {
      expect((await minutesPerDay(id)).length).toBeGreaterThan(0);
      expect(await missing(id)).toBe(0);
    }
  });

  it("due esami vicini: gli ultimi giorni sono solo del primo, poi tutto al secondo", async () => {
    const first = await addExam("Analisi", 16, 45, 50);
    const second = await addExam("Fisica", 20, 45, 50);
    const w = { ...m, weekly: Array(7).fill(240) };
    await replan(w);
    const { exams, days } = await studyOverview(w);

    expect(exams.map((e) => [e.name, e.daysLeft])).toEqual([["Analisi", 16], ["Fisica", 20]]);
    expect(exams[0]!.focusFrom).toBe(addDays(today, 13));
    expect(exams[1]!.focusFrom).toBe(addDays(today, 16));
    expect(days).toHaveLength(20);
    const only = (from: number, to: number) => [...new Set(days.slice(from, to).flatMap((d) => d.parts.map((p) => p.examId)))];
    expect(only(13, 16)).toEqual([first]);
    expect(only(16, 20)).toEqual([second]);
    for (const d of days.slice(1, 13)) expect(d.parts.map((p) => p.examId)).toEqual([first, second]);
    for (const d of days) expect(d.parts.reduce((n, p) => n + p.minutes, 0)).toBeLessThanOrEqual(240);
  });

  it("la visione d'insieme mostra solo i propri esami", async () => {
    await addExam("Analisi", 16, 3, 50);
    await replan(m);
    expect(await studyOverview({ ...m, userId: "altro" })).toEqual({ exams: [], days: [] });
  });

  it("se nessuno ci sta, ognuno tiene la sua parte e non si superano le ore", async () => {
    const a = await addExam("Analisi", 16, 45, 80);
    const b = await addExam("Fisica", 16, 45, 80);
    await replan({ ...m, weekly: Array(7).fill(240) });
    for (const total of await minutesPerDay()) expect(total).toBeLessThanOrEqual(240);
    for (const id of [a, b]) expect(Math.min(...(await minutesPerDay(id)))).toBeGreaterThanOrEqual(60);
  });
});
