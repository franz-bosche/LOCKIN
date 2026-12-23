import { and, asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { aiUsage, db, dayLog, exam, examSimulation, material, profile, studySession, task, topic, user } from "@/db";
import { saveConnection } from "@/lib/ai/connection";
import { SIMULATION_SECONDS } from "@/lib/simulation";
import { ownSimulation, saveSimulationAnswers, simulationSummaryForExam, startSimulation, submitAndGradeSimulation } from "@/lib/simulation-db";
import { prepareTopic, splitAndPlan, weakSpotsForExam, type Member } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function setupReadyExam({ verified = true } = {}) {
  const id = `u-sim-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today, streak: 3, best: 5 });
  await saveConnection(id, { provider: "openrouter", apiKey: "sk-buona", model: "openrouter/free" });
  const [e] = await db.insert(exam).values({ userId: id, name: "Algoritmi", date: addDays(today, 20) }).returning();
  await db.insert(material).values({ userId: id, examId: e!.id, name: "dispensa.pdf", kind: "pdf", pages: ["uno", "due", "tre", "quattro", "cinque"] });
  const m: Member = { userId: id, today, minutes: 9 * 60, weekly: Array(7).fill(120) };
  await splitAndPlan(m, e!.id);
  const topics = await db.select().from(topic).where(eq(topic.examId, e!.id));
  await prepareTopic(id, topics[0]!.id);
  if (verified) {
    const [first] = await db.select({ id: task.id }).from(task).where(and(eq(task.topicId, topics[0]!.id), eq(task.kind, "studio"))).limit(1);
    await db.update(task).set({ status: "fatto", doneAt: new Date() }).where(eq(task.id, first!.id));
  }
  return { userId: id, examId: e!.id, topics };
}

beforeEach(async () => {
  await db.delete(user);
});

describe("simulazione d'esame (DB)", () => {
  it("non parte e non mostra domande di argomenti mai verificati, nemmeno se segnati Lo so già", async () => {
    const { userId, examId, topics } = await setupReadyExam({ verified: false });
    await db.update(topic).set({ known: true }).where(eq(topic.id, topics[0]!.id));

    expect((await simulationSummaryForExam(userId, examId)).readyQuestionCount).toBe(0);
    await expect(startSimulation(userId, examId)).rejects.toThrow(/Supera prima la verifica/);
    expect(await db.select().from(examSimulation).where(eq(examSimulation.examId, examId))).toHaveLength(0);
  });

  it("pesca solo dagli argomenti verificati anche se altri sono pronti", async () => {
    const { userId, examId, topics } = await setupReadyExam();
    await prepareTopic(userId, topics[1]!.id);

    const { simulation } = await ownSimulation(userId, await startSimulation(userId, examId));
    expect(new Set(simulation.questions.map((q) => q.topicId))).toEqual(new Set([topics[0]!.id]));
  });

  it("due avvii simultanei creano una sola simulazione aperta", async () => {
    const { userId, examId } = await setupReadyExam();
    await Promise.all([db.execute(sql`select pg_sleep(0.05)`), db.execute(sql`select pg_sleep(0.05)`)]);

    const [id1, id2] = await Promise.all([startSimulation(userId, examId), startSimulation(userId, examId)]);
    expect(id1).toBe(id2);
    expect(await db.select().from(examSimulation).where(eq(examSimulation.examId, examId))).toHaveLength(1);
  });

  it("due consegne simultanee fanno una sola richiesta AI e non toccano serie, task o punti deboli", async () => {
    const { userId, examId } = await setupReadyExam();
    const simId = await startSimulation(userId, examId);
    const [usageBefore] = await db.select().from(aiUsage).where(eq(aiUsage.userId, userId));
    const tasksBefore = await db.select().from(task).where(eq(task.userId, userId)).orderBy(asc(task.id));

    const answers = ["giusto 1", "giusto 2", "giusto 3", "giusto 4", "parziale 5", "boh 6"];
    await Promise.all([db.execute(sql`select pg_sleep(0.05)`), db.execute(sql`select pg_sleep(0.05)`)]);
    const results = await Promise.allSettled([submitAndGradeSimulation(userId, simId, answers), submitAndGradeSimulation(userId, simId, answers)]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [usageAfter] = await db.select().from(aiUsage).where(eq(aiUsage.userId, userId));
    expect(usageAfter!.requests - usageBefore!.requests).toBe(1);

    const { simulation } = await ownSimulation(userId, simId);
    expect(simulation.status).toBe("valutata");
    expect(simulation.grade).toBe(23);

    // Nessun effetto su serie, task, day_log, study_session o punti deboli.
    const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
    expect(p!.streak).toBe(3);
    expect(await db.select().from(task).where(eq(task.userId, userId)).orderBy(asc(task.id))).toEqual(tasksBefore);
    expect(await db.select().from(dayLog).where(eq(dayLog.userId, userId))).toHaveLength(0);
    expect(await db.select().from(studySession).where(eq(studySession.userId, userId))).toHaveLength(0);
    expect((await weakSpotsForExam(userId, examId)).hasChecks).toBe(false);
  });

  it("risposte tutte vuote danno voto 0 senza chiamare l'AI", async () => {
    const { userId, examId } = await setupReadyExam();
    const simId = await startSimulation(userId, examId);
    const [usageBefore] = await db.select().from(aiUsage).where(eq(aiUsage.userId, userId));

    const res = await submitAndGradeSimulation(userId, simId, ["", "  ", "", "", "", ""]);
    expect(res.grade).toBe(0);
    const [usageAfter] = await db.select().from(aiUsage).where(eq(aiUsage.userId, userId));
    expect(usageAfter!.requests).toBe(usageBefore!.requests);
  });

  it("se l'AI fallisce le risposte restano salvate e si può riprovare", async () => {
    const { userId, examId } = await setupReadyExam();
    const simId = await startSimulation(userId, examId);
    await saveConnection(userId, { provider: "openrouter", apiKey: "sk-finita", model: "x" });

    const answers = ["giusto 1", "giusto 2", "giusto 3", "giusto 4", "giusto 5", "giusto 6"];
    await expect(submitAndGradeSimulation(userId, simId, answers)).rejects.toMatchObject({ kind: "limite" });

    const mid = await ownSimulation(userId, simId);
    expect(mid.simulation.status).toBe("consegnata");
    expect(mid.simulation.answers).toEqual(answers);
    expect(mid.simulation.gradingAt).toBeNull();

    // Ripristina chiave buona e riprova senza passare di nuovo le risposte.
    await saveConnection(userId, { provider: "openrouter", apiKey: "sk-buona", model: "openrouter/free" });
    const retried = await submitAndGradeSimulation(userId, simId);
    expect(retried.grade).toBe(30);
  });

  it("gestisce revisioni vecchie in ritardo e scadenza del timer", async () => {
    const { userId, examId } = await setupReadyExam();
    const simId = await startSimulation(userId, examId);

    const newer = ["giusto", "giusto", "giusto", "giusto", "giusto", "giusto"];
    const older = ["vecchio", "", "", "", "", ""];
    await saveSimulationAnswers(userId, simId, newer, 5);
    await saveSimulationAnswers(userId, simId, older, 3); // revisione vecchia: ignorata
    expect((await ownSimulation(userId, simId)).simulation.answers).toEqual(newer);

    // Dopo la scadenza + margine, rifiuta nuove modifiche e consegna usando ciò che era salvato.
    const expiredAt = new Date(Date.now() + (SIMULATION_SECONDS + 30) * 1000);
    await expect(saveSimulationAnswers(userId, simId, older, 6, expiredAt)).rejects.toThrow(/Tempo scaduto/);

    const graded = await submitAndGradeSimulation(userId, simId, older, expiredAt);
    expect(graded.grade).toBe(30);
    expect((await ownSimulation(userId, simId)).simulation.answers).toEqual(newer);
  });

  it("isola gli utenti su avvio, salvataggio, consegna e lettura, e cancella in cascade con l'account", async () => {
    const a = await setupReadyExam();
    const b = await setupReadyExam();
    const simB = await startSimulation(b.userId, b.examId);

    await expect(startSimulation(a.userId, b.examId)).rejects.toThrow(/Esame non trovato/);
    await expect(ownSimulation(a.userId, simB)).rejects.toThrow(/Simulazione non trovata/);
    await expect(saveSimulationAnswers(a.userId, simB, ["a", "b", "c", "d", "e", "f"], 1)).rejects.toThrow(/Simulazione non trovata/);
    await expect(submitAndGradeSimulation(a.userId, simB)).rejects.toThrow(/Simulazione non trovata/);

    await db.delete(user).where(eq(user.id, b.userId));
    expect(await db.select().from(examSimulation).where(eq(examSimulation.id, simB))).toHaveLength(0);
  });
});
