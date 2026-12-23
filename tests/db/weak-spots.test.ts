import { beforeEach, describe, expect, it } from "vitest";
import { db, exam, profile, studySession, task, topic, user } from "@/db";
import { weakSpotsForExam } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function setupExam() {
  const id = `u-weak-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  const [e] = await db.insert(exam).values({ userId: id, name: "Analisi", date: addDays(today, 20) }).returning();
  const [tp] = await db
    .insert(topic)
    .values({ userId: id, examId: e!.id, position: 0, title: "Limiti", minutes: 30, source: { materialId: "m", from: 1, to: 1 } })
    .returning();
  const [tk] = await db
    .insert(task)
    .values({ userId: id, examId: e!.id, topicId: tp!.id, kind: "studio", day: today, minutes: 30, share: 1, sort: 0, status: "fatto" })
    .returning();
  return { userId: id, examId: e!.id, topicId: tp!.id, taskId: tk!.id };
}

beforeEach(async () => {
  await db.delete(user);
});

describe("weakSpotsForExam", () => {
  it("estrae errori anche da verifiche superate, nasconde quelli recuperati e isola gli utenti", async () => {
    const a = await setupExam();
    const b = await setupExam();
    const t1 = new Date("2027-01-01T10:00:00Z");
    const t2 = new Date("2027-01-02T10:00:00Z");

    await db.insert(studySession).values([
      {
        userId: a.userId,
        taskId: a.taskId,
        status: "rifare",
        startedAt: t1,
        endedAt: t1,
        checks: [
          { question: "D1", answer: "R1", given: "err1", ok: false, note: "Rivedi D1" },
          { question: "D2", answer: "R2", given: "err2", ok: false, note: "Rivedi D2" },
        ],
      },
      {
        userId: a.userId,
        taskId: a.taskId,
        status: "superata",
        startedAt: t2,
        endedAt: t2,
        checks: [
          { question: "D1", answer: "R1", given: "giusto", ok: true, note: "Ok" },
          { question: "D3", answer: "R3", given: "err3", ok: false, note: "Rivedi D3" },
        ],
      },
      {
        userId: b.userId,
        taskId: b.taskId,
        status: "rifare",
        startedAt: t2,
        endedAt: t2,
        checks: [{ question: "Segreto B", answer: "RB", given: "errB", ok: false, note: "Solo di B" }],
      },
    ]);

    const resA = await weakSpotsForExam(a.userId, a.examId);
    expect(resA.hasChecks).toBe(true);
    expect(resA.topics).toHaveLength(1);
    expect(resA.topics[0]!.mistakes.map((m) => m.question)).toEqual(["D3", "D2"]);

    // Isolamento: A non può aprire i punti deboli dell'esame di B.
    await expect(weakSpotsForExam(a.userId, b.examId)).rejects.toThrow(/Esame non trovato/);
  });
});
