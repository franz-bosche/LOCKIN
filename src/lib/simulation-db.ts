import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { db, exam, examSimulation, task, topic, type SimulationCheck } from "@/db";
import { ask } from "./ai/client";
import { AiError } from "./ai/errors";
import { quote, SIMULATION_CHECK, simulationCheckSchema } from "./ai/prompts";
import { UserError } from "./errors";
import { isTopicClosed } from "./progress";
import {
  gradeSimulation,
  isSimulationExpired,
  pickSimulationQuestions,
  SIMULATION_GRACE_SECONDS,
  SIMULATION_QUESTIONS,
} from "./simulation";
import { ownExam } from "./study";

const GRADING_TIMEOUT_MS = 5 * 60_000;

/**
 * Argomenti da cui può pescare la simulazione: pronti e con almeno una verifica superata.
 * Le domande sono quelle delle verifiche e la correzione mostra le risposte: con gli altri si potrebbe copiare.
 */
const simulationTopics = (userId: string, examId: string) =>
  and(
    eq(topic.userId, userId),
    eq(topic.examId, examId),
    isNotNull(topic.questions),
    inArray(
      topic.id,
      db
        .select({ id: task.topicId })
        .from(task)
        .where(and(eq(task.userId, userId), eq(task.examId, examId), eq(task.status, "fatto"))),
    ),
  );

export async function ownSimulation(userId: string, simulationId: string) {
  const [row] = await db
    .select({ simulation: examSimulation, exam })
    .from(examSimulation)
    .innerJoin(exam, eq(exam.id, examSimulation.examId))
    .where(and(eq(examSimulation.id, simulationId), eq(examSimulation.userId, userId), eq(exam.userId, userId)));
  if (!row) throw new UserError("Simulazione non trovata.", 404);
  return row;
}

export async function simulationSummaryForExam(userId: string, examId: string, opts?: { verified?: boolean }) {
  if (!opts?.verified) await ownExam(userId, examId);
  const [topics, sims] = await Promise.all([
    db
      .select({ questions: topic.questions })
      .from(topic)
      .where(simulationTopics(userId, examId)),
    db
      .select({
        id: examSimulation.id,
        status: examSimulation.status,
        grade: examSimulation.grade,
        startedAt: examSimulation.startedAt,
        endedAt: examSimulation.endedAt,
      })
      .from(examSimulation)
      .where(and(eq(examSimulation.userId, userId), eq(examSimulation.examId, examId)))
      .orderBy(desc(examSimulation.startedAt)),
  ]);

  const readyQuestionCount = topics.reduce((sum, t) => sum + (t.questions?.length ?? 0), 0);
  const open = sims.find((s) => s.status !== "valutata") ?? null;
  const past = sims.filter((s) => s.status === "valutata");
  return { readyQuestionCount, openSimulationId: open?.id ?? null, past };
}

/** Avvia una nuova simulazione d'esame (o restituisce quella già aperta). L'indice unico parziale garantisce al massimo una aperta per esame. */
export async function startSimulation(userId: string, examId: string): Promise<string> {
  await ownExam(userId, examId);

  const [existing] = await db
    .select({ id: examSimulation.id })
    .from(examSimulation)
    .where(and(eq(examSimulation.userId, userId), eq(examSimulation.examId, examId), ne(examSimulation.status, "valutata")))
    .limit(1);
  if (existing) return existing.id;

  const [topics, tasks, pastSims] = await Promise.all([
    db
      .select({ id: topic.id, title: topic.title, known: topic.known, questions: topic.questions })
      .from(topic)
      .where(simulationTopics(userId, examId)),
    db
      .select({ topicId: task.topicId, kind: task.kind, status: task.status, share: task.share })
      .from(task)
      .where(and(eq(task.userId, userId), eq(task.examId, examId))),
    db
      .select({ questions: examSimulation.questions })
      .from(examSimulation)
      .where(and(eq(examSimulation.userId, userId), eq(examSimulation.examId, examId))),
  ]);

  const used = new Set(pastSims.flatMap((s) => s.questions.map((q) => q.question.trim())));
  const tasksByTopic = new Map<string, typeof tasks>();
  for (const x of tasks) {
    const list = tasksByTopic.get(x.topicId);
    if (list) list.push(x);
    else tasksByTopic.set(x.topicId, [x]);
  }
  const pools = topics
    .filter((t) => (t.questions?.length ?? 0) > 0)
    .map((t) => {
      const mine = tasksByTopic.get(t.id) ?? [];
      return {
        id: t.id,
        title: t.title,
        priority: t.known || isTopicClosed(mine, t.known),
        questions: t.questions!,
      };
    });

  const picked = pickSimulationQuestions(pools, used, SIMULATION_QUESTIONS);
  if (!picked) {
    throw new UserError("Supera prima la verifica di almeno un argomento: la simulazione usa solo quelli.");
  }

  const [created] = await db
    .insert(examSimulation)
    .values({
      userId,
      examId,
      questions: picked,
      answers: picked.map(() => ""),
    })
    .onConflictDoNothing()
    .returning({ id: examSimulation.id });

  if (created) return created.id;

  // Due avvii simultanei: l'indice unico parziale ha bloccato il secondo, restituiamo la simulazione aperta.
  const [winner] = await db
    .select({ id: examSimulation.id })
    .from(examSimulation)
    .where(and(eq(examSimulation.userId, userId), eq(examSimulation.examId, examId), ne(examSimulation.status, "valutata")))
    .limit(1);
  if (!winner) throw new UserError("Non sono riuscito ad avviare la simulazione. Riprova.");
  return winner.id;
}

/** Salva le bozze di risposta sul server: rifiuta se già consegnata o scaduta; ignora revisioni vecchie arrivate in ritardo. */
export async function saveSimulationAnswers(userId: string, simulationId: string, answers: string[], rev: number, now = new Date()) {
  const { simulation: s } = await ownSimulation(userId, simulationId);
  if (s.status !== "attiva") throw new UserError("La simulazione è già consegnata.", 409);
  if (isSimulationExpired(s.startedAt, now, SIMULATION_GRACE_SECONDS)) {
    throw new UserError("Tempo scaduto: le risposte non possono più essere modificate.", 409);
  }
  if (answers.length !== s.questions.length) throw new UserError("Numero di risposte non valido.", 400);

  await db
    .update(examSimulation)
    .set({ answers, answersRev: rev })
    .where(
      and(
        eq(examSimulation.id, simulationId),
        eq(examSimulation.userId, userId),
        eq(examSimulation.status, "attiva"),
        lt(examSimulation.answersRev, rev),
      ),
    );
}

/**
 * Consegna e corregge una simulazione (o riprova la correzione se l'AI aveva fallito).
 * - Prenota la correzione in modo atomico con gradingAt (timeout 5 min), così due consegne insieme fanno una sola richiesta AI.
 * - Le risposte vuote sono marcate "sbagliata" senza chiamare l'AI; se sono tutte vuote, 0 richieste AI e voto 0.
 * - Non tocca serie, task, day_log, study_session né Punti deboli.
 */
export async function submitAndGradeSimulation(userId: string, simulationId: string, incomingAnswers?: string[], now = new Date()) {
  const { simulation: s, exam: e } = await ownSimulation(userId, simulationId);
  if (s.status === "valutata") return { grade: s.grade! };

  if (s.status === "attiva") {
    const canAcceptIncoming =
      incomingAnswers &&
      incomingAnswers.length === s.questions.length &&
      !isSimulationExpired(s.startedAt, now, SIMULATION_GRACE_SECONDS);

    await db
      .update(examSimulation)
      .set({
        status: "consegnata",
        ...(canAcceptIncoming ? { answers: incomingAnswers } : {}),
      })
      .where(and(eq(examSimulation.id, simulationId), eq(examSimulation.userId, userId), eq(examSimulation.status, "attiva")));
  }

  // Prenotazione atomica della correzione (come preparingAt).
  const [claimed] = await db
    .update(examSimulation)
    .set({ gradingAt: now })
    .where(
      and(
        eq(examSimulation.id, simulationId),
        eq(examSimulation.userId, userId),
        eq(examSimulation.status, "consegnata"),
        or(isNull(examSimulation.gradingAt), lt(examSimulation.gradingAt, new Date(now.getTime() - GRADING_TIMEOUT_MS))),
      ),
    )
    .returning();
  if (!claimed) throw new UserError("Sto già correggendo la simulazione. Aspetta un attimo.", 409);

  try {
    const questions = claimed.questions;
    const answers = claimed.answers;
    const nonEmpty = questions
      .map((q, index) => ({ q, index, given: (answers[index] ?? "").trim() }))
      .filter((x) => x.given.length > 0);

    let aiResults: { verdict: "giusta" | "parziale" | "sbagliata"; note: string }[] = [];
    if (nonEmpty.length > 0) {
      const prompt = [
        `Esame: ${e.name}`,
        ...nonEmpty.map((item, idx) =>
          [
            `Domanda ${idx + 1} (${item.q.topicTitle}): ${item.q.question}`,
            `Risposta attesa: ${item.q.answer}`,
            quote(`risposta_${idx + 1}`, item.given),
          ].join("\n"),
        ),
      ].join("\n\n");

      const res = await ask(userId, {
        instructions: SIMULATION_CHECK,
        prompt,
        schema: simulationCheckSchema,
        careful: true,
      });
      if (res.results.length !== nonEmpty.length) throw new AiError("formato");
      aiResults = res.results;
    }

    const resultByIndex = new Map(nonEmpty.map((item, idx) => [item.index, aiResults[idx]!]));
    const checks: SimulationCheck[] = questions.map((q, i) => {
      const given = answers[i] ?? "";
      const ai = resultByIndex.get(i);
      if (!ai) {
        return { ...q, given, verdict: "sbagliata", note: "Nessuna risposta." };
      }
      return { ...q, given, verdict: ai.verdict, note: ai.note };
    });

    const { grade } = gradeSimulation(checks.map((c) => c.verdict));

    await db
      .update(examSimulation)
      .set({
        status: "valutata",
        checks,
        grade,
        endedAt: new Date(),
        gradingAt: null,
      })
      .where(and(eq(examSimulation.id, simulationId), eq(examSimulation.userId, userId), eq(examSimulation.status, "consegnata")));

    return { grade };
  } catch (error) {
    await db
      .update(examSimulation)
      .set({ gradingAt: null })
      .where(and(eq(examSimulation.id, simulationId), eq(examSimulation.userId, userId)));
    throw error;
  }
}
