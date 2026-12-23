import { and, eq, gt } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, dayLog, exam, material, profile, studySession, task, topic, user } from "@/db";
import { saveConnection } from "@/lib/ai/connection";
import { missingPages, size } from "@/lib/coverage";
import { closeUserDays } from "@/lib/days";
import { EARLY_CARRIED } from "@/lib/streak";
import { examSummaries, progressFor, replan, setTopicKnown, splitAndPlan, startSession, weakSpotsForExam, type Member } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function setupPlanned(pages = ["uno", "due", "tre", "quattro", "cinque"]) {
  const id = `u-known-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  await saveConnection(id, { provider: "openrouter", apiKey: "sk-buona", model: "openrouter/free" });
  const [e] = await db.insert(exam).values({ userId: id, name: "Algoritmi", date: addDays(today, 20) }).returning();
  await db.insert(material).values({ userId: id, examId: e!.id, name: "dispensa.pdf", kind: "pdf", pages });
  const m: Member = { userId: id, today, minutes: 9 * 60, weekly: Array(7).fill(120) };
  await splitAndPlan(m, e!.id);
  const topics = await db.select().from(topic).where(eq(topic.examId, e!.id)).orderBy(topic.position);
  return { m, examId: e!.id, topics };
}

beforeEach(async () => {
  await db.delete(user);
});

describe("setTopicKnown", () => {
  it("toglie gli impegni futuri, tiene i ripassi, conserva sessioni/checks, non segna pagine fuori e su annulla rimette lo studio", async () => {
    const { m, examId, topics } = await setupPlanned();
    const lastTopic = topics.at(-1)!;
    const futureStudio = await db
      .select()
      .from(task)
      .where(and(eq(task.examId, examId), eq(task.topicId, lastTopic.id), gt(task.day, today), eq(task.kind, "studio")));
    const target = futureStudio[0]!;
    const sessionId = await startSession(m.userId, target.id);
    await db
      .update(studySession)
      .set({ seconds: 1200 })
      .where(eq(studySession.id, sessionId));
    await db.insert(studySession).values({
      userId: m.userId,
      taskId: target.id,
      status: "rifare",
      startedAt: new Date(),
      endedAt: new Date(),
      seconds: 600,
      checks: [{ question: "Q2", answer: "A2", given: "err", ok: false, note: "Nota" }],
    });

    await setTopicKnown(m, target.topicId, true);

    const afterTasks = await db.select().from(task).where(eq(task.topicId, target.topicId));
    expect(afterTasks.some((t) => t.kind === "studio" && (t.status === "da_fare" || t.status === "sospeso"))).toBe(false);
    expect(afterTasks.some((t) => t.kind === "ripasso" && t.status === "da_fare")).toBe(true);

    const [sess] = await db.select().from(studySession).where(eq(studySession.id, sessionId));
    expect(sess).toMatchObject({ status: "annullata", runningSince: null });
    const weak = await weakSpotsForExam(m.userId, examId);
    expect(weak.topics.some((tp) => tp.topicId === target.topicId)).toBe(true);

    const [mat] = await db.select().from(material).where(eq(material.examId, examId));
    const currentTopics = await db.select().from(topic).where(eq(topic.examId, examId));
    const missing = missingPages(mat!.pages.length, currentTopics.map((t) => t.source)).reduce((n, r) => n + size(r), 0);
    expect(missing).toBe(0);

    // Annulla: lo studio torna nel piano.
    await setTopicKnown(m, target.topicId, false);
    const restored = await db.select().from(task).where(and(eq(task.topicId, target.topicId), eq(task.kind, "studio"), eq(task.status, "da_fare")));
    expect(restored.length).toBeGreaterThan(0);

    // Segnare tutti gli argomenti known non genera errori.
    for (const tp of topics) await setTopicKnown(m, tp.id, true);
    const prog = await progressFor(m.userId, today, "Europe/Rome");
    expect(prog.exams[0]).toMatchObject({ closedTopics: 0, knownTopics: topics.length, totalTopics: topics.length });
  });

  it("impegno di oggi aperto: segnare alle 23:30 lo lascia da fare con sessione aperta, resiste al ricalcolo e se saltato azzera la serie", async () => {
    const { m, examId } = await setupPlanned();
    await db.update(profile).set({ streak: 4, best: 6 }).where(eq(profile.userId, m.userId));
    const todayStudio = await db
      .select()
      .from(task)
      .where(and(eq(task.examId, examId), eq(task.day, today), eq(task.kind, "studio")));
    const target = todayStudio[0]!;
    const sessionId = await startSession(m.userId, target.id);

    const lateMember: Member = { ...m, minutes: 23 * 60 + 30 };
    await setTopicKnown(lateMember, target.topicId, true);

    // L'impegno di oggi resta da fare e la sua sessione aperta non viene annullata.
    const [afterMark] = await db.select().from(task).where(eq(task.id, target.id));
    expect(afterMark).toMatchObject({ day: today, status: "da_fare" });
    const [sess] = await db.select().from(studySession).where(eq(studySession.id, sessionId));
    expect(sess!.status).toBe("attiva");

    // Anche dopo "Ricalcola il piano", l'impegno di oggi resta.
    await replan(lateMember, examId);
    const [afterReplan] = await db.select().from(task).where(eq(task.id, target.id));
    expect(afterReplan).toMatchObject({ day: today, status: "da_fare" });

    // Annullare mentre l'impegno di oggi è ancora aperto non raddoppia lo studio (remaining conta già la quota tenuta).
    await setTopicKnown(lateMember, target.topicId, false);
    const openAfterUndo = await db
      .select()
      .from(task)
      .where(and(eq(task.topicId, target.topicId), eq(task.kind, "studio"), eq(task.status, "da_fare")));
    expect(openAfterUndo.reduce((sum, t) => sum + t.share, 0)).toBeCloseTo(1, 4);

    // Risegna e chiude il giorno senza finirlo: esito "saltato" e serie a 0.
    await setTopicKnown(lateMember, target.topicId, true);
    const closed = await closeUserDays(m.userId, addDays(today, 1));
    expect(closed!.streak).toBe(0);
    const [log] = await db.select().from(dayLog).where(and(eq(dayLog.userId, m.userId), eq(dayLog.day, today)));
    expect(log!.outcome).toBe("saltato");
  });

  it("più recuperi Lo so già che superano le ore di oggi restano tutti dopo il ricalcolo", async () => {
    const { m, examId, topics } = await setupPlanned();
    await db.delete(task).where(eq(task.examId, examId));
    // 3 recuperi da 60 min (= 180 min > 120 min di capacità giornaliera) su argomenti "Lo so già".
    for (let i = 0; i < 3; i++) {
      await db.update(topic).set({ known: true }).where(eq(topic.id, topics[i]!.id));
      await db.insert(task).values({
        userId: m.userId,
        examId,
        topicId: topics[i]!.id,
        kind: "studio",
        day: today,
        minutes: 60,
        share: 1,
        sort: i,
        status: "da_fare",
        carried: 1,
      });
    }

    await replan(m, examId);
    const remaining = await db
      .select()
      .from(task)
      .where(and(eq(task.examId, examId), eq(task.day, today), eq(task.kind, "studio"), eq(task.status, "da_fare")));
    expect(remaining).toHaveLength(3);
  });

  it("un anticipato aperto (carried = -1) esce subito quando si segna Lo so già", async () => {
    const { m, examId, topics } = await setupPlanned();
    const earlyTopic = topics[1]!;
    await db.delete(task).where(and(eq(task.topicId, earlyTopic.id), eq(task.kind, "studio")));
    const [early] = await db
      .insert(task)
      .values({
        userId: m.userId,
        examId,
        topicId: earlyTopic.id,
        kind: "studio",
        day: today,
        minutes: 30,
        share: 1,
        sort: 9,
        status: "da_fare",
        carried: EARLY_CARRIED,
      })
      .returning();

    await setTopicKnown(m, earlyTopic.id, true);
    const stillThere = await db.select().from(task).where(eq(task.id, early!.id));
    expect(stillThere).toHaveLength(0);
  });

  it("con metà parti già fatte, annulla rimette solo la quota mancante", async () => {
    const { m, examId, topics } = await setupPlanned();
    const tp = topics[0]!;
    await db.delete(task).where(eq(task.topicId, tp.id));
    await db.insert(task).values([
      { userId: m.userId, examId, topicId: tp.id, kind: "studio", day: addDays(today, -1), minutes: 30, part: 1, parts: 2, share: 0.5, sort: 0, status: "fatto" },
      { userId: m.userId, examId, topicId: tp.id, kind: "studio", day: addDays(today, 2), minutes: 30, part: 2, parts: 2, share: 0.5, sort: 1, status: "da_fare" },
    ]);

    await setTopicKnown(m, tp.id, true);
    await setTopicKnown(m, tp.id, false);

    const openStudio = await db
      .select()
      .from(task)
      .where(and(eq(task.topicId, tp.id), eq(task.kind, "studio"), eq(task.status, "da_fare")));
    const openShare = openStudio.reduce((s, t) => s + t.share, 0);
    expect(openShare).toBeCloseTo(0.5, 4);
  });

  it("un utente non può segnare l'argomento di un altro", async () => {
    const a = await setupPlanned();
    const b = await setupPlanned();

    await expect(setTopicKnown(a.m, b.topics[0]!.id, true)).rejects.toThrow(/Argomento non trovato/);
    const [bTopic] = await db.select().from(topic).where(eq(topic.id, b.topics[0]!.id));
    expect(bTopic!.known).toBe(false);
  });

  it("examSummaries conta nel totale i task persi dopo l'esame ma esclude quelli messi a perso prima da Lo so già", async () => {
    const { m, examId, topics } = await setupPlanned();
    const [e] = await db.select().from(exam).where(eq(exam.id, examId));
    await db.delete(task).where(eq(task.examId, examId));
    await db.insert(task).values([
      { userId: m.userId, examId, topicId: topics[0]!.id, kind: "studio", day: today, minutes: 30, share: 1, sort: 0, status: "fatto" },
      { userId: m.userId, examId, topicId: topics[1]!.id, kind: "studio", day: e!.date, minutes: 30, share: 1, sort: 1, status: "perso" },
      { userId: m.userId, examId, topicId: topics[2]!.id, kind: "studio", day: addDays(today, 1), minutes: 30, share: 1, sort: 2, status: "perso" },
    ]);

    const [summary] = await examSummaries(m.userId);
    expect(summary).toMatchObject({ id: examId, done: 1, total: 2 });
  });
});
