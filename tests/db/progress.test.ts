import { beforeEach, describe, expect, it } from "vitest";
import { db, dayLog, exam, profile, studySession, task, topic, user } from "@/db";
import { progressFor } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function makeUser() {
  const id = `u-prog-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  return id;
}

beforeEach(async () => {
  await db.delete(user);
});

describe("progressFor", () => {
  it("restituisce dati puliti per un utente nuovo senza esami né sessioni", async () => {
    const u = await makeUser();
    const p = await progressFor(u, today, "Europe/Rome");

    expect(p.calendar).toHaveLength(60);
    expect(p.calendar.at(-1)).toEqual({ day: today, state: "oggi" });
    expect(p.calendar.slice(0, -1).every((d) => d.state === "nessuno")).toBe(true);
    expect(p.weekly).toHaveLength(8);
    expect(p.weekly.every((w) => w.minutes === 0)).toBe(true);
    expect(p.exams).toEqual([]);
  });

  it("conta sessioni annullate e timer in corso, argomenti chiusi e isola completamente gli utenti", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const now = new Date();
    const yesterday = addDays(today, -1);

    // Dati dell'utente B: non devono mai comparire nei progressi di A.
    await db.insert(dayLog).values({ userId: b, day: yesterday, outcome: "saltato", streakBefore: 3, open: 1 });
    const [examB] = await db.insert(exam).values({ userId: b, name: "Esame di B", date: addDays(today, 30) }).returning();
    const [topicB] = await db
      .insert(topic)
      .values({ userId: b, examId: examB!.id, position: 0, title: "Segreto B", minutes: 30, source: { materialId: "m", from: 1, to: 1 } })
      .returning();
    const [taskB] = await db
      .insert(task)
      .values({ userId: b, examId: examB!.id, topicId: topicB!.id, kind: "studio", day: today, minutes: 30, share: 1, sort: 0, status: "fatto" })
      .returning();
    await db.insert(studySession).values({ userId: b, taskId: taskB!.id, status: "superata", startedAt: now, seconds: 3600 });

    // Dati dell'utente A: 1 giorno tenuto, 1 esame con 2 argomenti (1 chiuso, 1 aperto), 1 sessione annullata (30m) + 1 attiva (10m).
    await db.insert(dayLog).values({ userId: a, day: yesterday, outcome: "tenuto", streakBefore: 0, open: 0 });
    const [examA] = await db.insert(exam).values({ userId: a, name: "Fisica", date: addDays(today, 25) }).returning();
    const [t1] = await db
      .insert(topic)
      .values({ userId: a, examId: examA!.id, position: 0, title: "Meccanica", minutes: 60, source: { materialId: "m", from: 1, to: 1 } })
      .returning();
    const [t2] = await db
      .insert(topic)
      .values({ userId: a, examId: examA!.id, position: 1, title: "Ottica", minutes: 60, source: { materialId: "m", from: 2, to: 2 } })
      .returning();
    const [taskA1] = await db
      .insert(task)
      .values({ userId: a, examId: examA!.id, topicId: t1!.id, kind: "studio", day: yesterday, minutes: 60, share: 1, sort: 0, status: "fatto" })
      .returning();
    const [taskA2] = await db
      .insert(task)
      .values({ userId: a, examId: examA!.id, topicId: t2!.id, kind: "studio", day: today, minutes: 60, share: 1, sort: 1, status: "da_fare" })
      .returning();
    await db.insert(studySession).values([
      { userId: a, taskId: taskA1!.id, status: "annullata", startedAt: now, seconds: 1800, runningSince: null },
      { userId: a, taskId: taskA2!.id, status: "attiva", startedAt: now, seconds: 0, runningSince: new Date(now.getTime() - 600_000) },
    ]);

    const pA = await progressFor(a, today, "Europe/Rome", now);
    expect(pA.calendar.find((d) => d.day === yesterday)!.state).toBe("tenuto");
    expect(pA.weekly.at(-1)!.minutes).toBe(40);
    expect(pA.exams).toEqual([{ id: examA!.id, name: "Fisica", date: addDays(today, 25), closedTopics: 1, knownTopics: 0, totalTopics: 2 }]);
  });
});
