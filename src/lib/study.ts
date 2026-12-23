import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, notExists, or, sql } from "drizzle-orm";
import { createEmptyCard } from "ts-fsrs";
import { db, exam, flashcard, material, studySession, task, topic, type Check, type Question, type Source, type Tx } from "@/db";
import { ask, type Image } from "./ai/client";
import { AiError } from "./ai/errors";
import { CHECK, checkSchema, quote, STUDY, studySchema, TOPICS, topicsSchema } from "./ai/prompts";
import { UserError } from "./errors";
import { planExam } from "./planner";
import { PASS_MARK, QUESTIONS_PER_CHECK, requiredSeconds, sortTasks } from "./streak";
import { localNow, type Day } from "./time";

export type Member = { userId: string; today: Day; minutes: number; weekly: number[] };

const TOPICS_BUDGET = 60_000;
const STUDY_BUDGET = 60_000;
const MAX_TOPICS = 40;
/** Le flashcard restano fuori dal ripasso finché l'argomento non è stato studiato. */
export const NOT_STARTED = new Date("9999-01-01T00:00:00Z");
const PREPARING_TIMEOUT_MS = 5 * 60_000;
const MAX_STRETCH_SECONDS = 3 * 3600;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

export async function ownExam(userId: string, examId: string) {
  const [e] = await db.select().from(exam).where(and(eq(exam.id, examId), eq(exam.userId, userId)));
  if (!e) throw new UserError("Esame non trovato.", 404);
  return e;
}

export async function ownTopic(userId: string, topicId: string) {
  const [t] = await db.select().from(topic).where(and(eq(topic.id, topicId), eq(topic.userId, userId)));
  if (!t) throw new UserError("Argomento non trovato.", 404);
  return t;
}

/** Divide in argomenti i materiali non ancora divisi, poi (ri)calcola il piano. Costa una richiesta AI. */
export async function splitAndPlan(m: Member, examId: string) {
  const e = await ownExam(m.userId, examId);
  if (e.date <= m.today) throw new UserError("La data dell'esame è passata: spostala prima di fare il piano.");

  const materials = await db
    .select()
    .from(material)
    .where(
      and(
        eq(material.examId, examId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(topic)
            .where(and(eq(topic.examId, examId), sql`${topic.source}->>'materialId' = ${material.id}`)),
        ),
      ),
    )
    .orderBy(asc(material.createdAt));

  if (materials.length) {
    const pageCount = materials.reduce((n, x) => n + x.pages.length, 0);
    const perPage = clamp(TOPICS_BUDGET / pageCount, 60, 1200);
    const text = materials
      .map((x, i) =>
        quote(
          "materiale",
          `Materiale ${i + 1}: ${x.name}\n${x.pages.map((p, n) => `[pagina ${n + 1}] ${p.slice(0, perPage)}`).join("\n")}`,
        ),
      )
      .join("\n\n")
      .slice(0, TOPICS_BUDGET * 2);
    const { topics } = await ask(m.userId, { instructions: TOPICS, prompt: `Esame: ${e.name}\n\n${text}`, schema: topicsSchema });

    const rows = topics.slice(0, MAX_TOPICS).flatMap((t) => {
      const source = materials[Math.round(t.material) - 1];
      if (!source || !t.title.trim()) return [];
      const from = clamp(t.from, 1, source.pages.length);
      return [
        {
          title: t.title.trim().slice(0, 120),
          minutes: clamp(t.minutes, 20, 180),
          source: { materialId: source.id, from, to: clamp(t.to, from, source.pages.length) } satisfies Source,
        },
      ];
    });
    if (!rows.length) throw new AiError("formato");

    await db.transaction(async (tx) => {
      const [last] = await tx.select({ n: count() }).from(topic).where(eq(topic.examId, examId));
      await tx.insert(topic).values(rows.map((r, i) => ({ ...r, userId: m.userId, examId, position: last!.n + i })));
      await replanIn(tx, m, examId);
    });
    return;
  }

  const [existing] = await db.select({ n: count() }).from(topic).where(eq(topic.examId, examId));
  if (!existing!.n) throw new UserError("Carica prima i materiali.");
  await replan(m, examId);
}

export async function replan(m: Member, examId: string) {
  await ownExam(m.userId, examId);
  await db.transaction((tx) => replanIn(tx, m, examId));
}

/**
 * Ricalcola i giorni futuri. Ciò che è già in programma per oggi resta (entro le ore di oggi):
 * ricalcolare non deve essere un modo per scappare dagli impegni.
 */
async function replanIn(tx: Tx, m: Member, examId: string) {
  const [e] = await tx.select().from(exam).where(eq(exam.id, examId)).for("update");
  const topics = await tx.select().from(topic).where(eq(topic.examId, examId)).orderBy(asc(topic.position));
  const tasks = await tx.select().from(task).where(eq(task.examId, examId));
  const others = await tx
    .select({ day: task.day, minutes: sql<number>`sum(${task.minutes})::int` })
    .from(task)
    .where(and(eq(task.userId, m.userId), ne(task.examId, examId), gte(task.day, m.today), inArray(task.status, ["da_fare", "sospeso", "fatto"])))
    .groupBy(task.day);

  const load: Record<Day, number> = Object.fromEntries(others.map((o) => [o.day, o.minutes]));
  const weekdayIndex = (new Date(`${m.today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const todayCapacity = m.weekly[weekdayIndex] ?? 0;

  const done = tasks.filter((t) => t.status === "fatto");
  const dueToday = sortTasks(
    tasks.filter((t) => (t.status === "da_fare" || t.status === "sospeso") && t.day <= m.today).map((t) => ({ ...t, examDate: e!.date })),
  );
  const kept: typeof dueToday = [];
  let keptMinutes = 0;
  for (const t of dueToday) {
    if (kept.length && keptMinutes + t.minutes > todayCapacity) break;
    kept.push(t);
    keptMinutes += t.minutes;
  }
  // Oggi è già pieno se c'erano impegni o se la giornata sta per finire.
  const hasToday = kept.length > 0 || done.some((t) => t.day === m.today);
  const leftToday = Math.max(0, 23 * 60 - m.minutes);
  load[m.today] = (load[m.today] ?? 0) + (hasToday ? todayCapacity : Math.max(0, todayCapacity - leftToday));

  const settled = [...done, ...kept];
  const remaining = new Map(
    topics.map((t) => [
      t.id,
      Math.max(0, 1 - settled.filter((x) => x.topicId === t.id && x.kind === "studio").reduce((n, x) => n + x.share, 0)),
    ]),
  );
  const reviewed = new Set(settled.filter((x) => x.kind === "ripasso").map((x) => x.topicId));

  const plan = planExam({
    topics: topics.map((t) => ({ id: t.id, minutes: remaining.get(t.id)! < 0.05 ? 0 : t.minutes * remaining.get(t.id)! })),
    reviews: topics.filter((t) => !reviewed.has(t.id)).map((t) => ({ id: t.id, minutes: t.minutes })),
    today: m.today,
    examDate: e!.date,
    weekly: m.weekly,
    load,
  });

  const drop = tasks.filter((t) => (t.status === "da_fare" || t.status === "sospeso") && !kept.some((k) => k.id === t.id)).map((t) => t.id);
  if (drop.length) await tx.delete(task).where(inArray(task.id, drop));
  if (plan.tasks.length) {
    await tx.insert(task).values(
      plan.tasks.map((t, i) => ({
        ...t,
        userId: m.userId,
        examId,
        sort: i,
        share: t.kind === "studio" ? remaining.get(t.topicId)! / t.parts : 0,
      })),
    );
  }
  await tx.update(exam).set({ missingMinutes: plan.missingMinutes }).where(eq(exam.id, examId));
}

async function topicText(source: Source) {
  const [m] = await db.select({ pages: material.pages }).from(material).where(eq(material.id, source.materialId));
  if (!m) throw new UserError("Il materiale di questo argomento non c'è più.", 404);
  return m.pages.slice(source.from - 1, source.to).join("\n\n").slice(0, STUDY_BUDGET);
}

/** Riassunto, schema, flashcard e domande in una sola richiesta AI. Se esistono già non fa nulla. */
export async function prepareTopic(userId: string, topicId: string) {
  const t = await ownTopic(userId, topicId);
  if (t.questions) return;

  const now = new Date();
  const [claimed] = await db
    .update(topic)
    .set({ preparingAt: now })
    .where(
      and(
        eq(topic.id, topicId),
        isNull(topic.questions),
        or(isNull(topic.preparingAt), lt(topic.preparingAt, new Date(now.getTime() - PREPARING_TIMEOUT_MS))),
      ),
    )
    .returning({ id: topic.id });
  if (!claimed) throw new UserError("Lo sto già preparando. Aspetta un attimo.", 409);

  try {
    const r = await ask(userId, {
      instructions: STUDY,
      prompt: `Argomento: ${t.title}\n\n${quote("materiale", await topicText(t.source))}`,
      schema: studySchema,
    });
    const filled = (q: { [k: string]: string }) => Object.values(q).every((v) => v.trim());
    const questions = r.questions.filter(filled).slice(0, 12);
    if (!r.summary.trim() || questions.length < QUESTIONS_PER_CHECK) throw new AiError("formato");
    const cards = r.cards.filter(filled).slice(0, 15);

    await db.transaction(async (tx) => {
      await tx.update(topic).set({ summary: r.summary, outline: r.outline, questions, preparingAt: null }).where(eq(topic.id, topicId));
      if (cards.length) {
        await tx.insert(flashcard).values(
          cards.map((c) => ({ userId, topicId, front: c.front, back: c.back, state: createEmptyCard(now), due: NOT_STARTED })),
        );
      }
    });
  } catch (error) {
    await db.update(topic).set({ preparingAt: null }).where(eq(topic.id, topicId));
    throw error;
  }
}

// --- Sessioni ---

export function elapsedSeconds(s: { seconds: number; runningSince: Date | null }, now = new Date()) {
  const stretch = s.runningSince ? (now.getTime() - s.runningSince.getTime()) / 1000 : 0;
  return s.seconds + Math.floor(Math.min(MAX_STRETCH_SECONDS, Math.max(0, stretch)));
}

export async function ownSession(userId: string, sessionId: string) {
  const [row] = await db
    .select({ session: studySession, task, topic, exam })
    .from(studySession)
    .innerJoin(task, eq(task.id, studySession.taskId))
    .innerJoin(topic, eq(topic.id, task.topicId))
    .innerJoin(exam, eq(exam.id, task.examId))
    .where(and(eq(studySession.id, sessionId), eq(studySession.userId, userId)));
  if (!row) throw new UserError("Sessione non trovata.", 404);
  return row;
}

export async function openSession(userId: string) {
  const [s] = await db
    .select({ id: studySession.id, taskId: studySession.taskId, status: studySession.status })
    .from(studySession)
    .innerJoin(task, eq(task.id, studySession.taskId))
    .where(and(eq(studySession.userId, userId), inArray(studySession.status, ["attiva", "domande"]), inArray(task.status, ["da_fare", "sospeso"])))
    .orderBy(desc(studySession.startedAt))
    .limit(1);
  return s ?? null;
}

/** Apre la sessione di un impegno, o riprende quella già aperta. Ce n'è sempre al massimo una. */
export async function startSession(userId: string, taskId: string) {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(task).where(and(eq(task.id, taskId), eq(task.userId, userId))).for("update");
    if (!t) throw new UserError("Impegno non trovato.", 404);
    if (t.status === "fatto" || t.status === "perso") throw new UserError("Questo impegno è già chiuso.");

    const previous = await tx.select().from(studySession).where(eq(studySession.taskId, taskId)).orderBy(desc(studySession.startedAt));
    const open = previous.find((s) => s.status === "attiva" || s.status === "domande");
    if (open) return open.id;

    // Una sessione in corso su un altro impegno viene annullata; una ferma alle domande resta in attesa.
    await tx
      .update(studySession)
      .set({ status: "annullata", runningSince: null, endedAt: new Date() })
      .where(and(eq(studySession.userId, userId), eq(studySession.status, "attiva")));
    const [created] = await tx
      .insert(studySession)
      .values({ userId, taskId, runningSince: new Date(), retry: previous.some((s) => s.status === "rifare") })
      .returning({ id: studySession.id });
    return created!.id;
  });
}

export async function setRunning(userId: string, sessionId: string, running: boolean) {
  const { session: s } = await ownSession(userId, sessionId);
  if (s.status !== "attiva" || Boolean(s.runningSince) === running) return;
  await db
    .update(studySession)
    .set(running ? { runningSince: new Date() } : { seconds: elapsedSeconds(s), runningSince: null })
    .where(and(eq(studySession.id, sessionId), eq(studySession.status, "attiva")));
}

function pick(pool: Question[], asked: Set<string>, n: number) {
  const shuffled = pool.map((q) => ({ q, r: Math.random() })).sort((a, b) => a.r - b.r).map((x) => x.q);
  return [...shuffled.filter((q) => !asked.has(q.question)), ...shuffled.filter((q) => asked.has(q.question))].slice(0, n);
}

export async function finishTimer(userId: string, sessionId: string) {
  const { session: s, task: t, topic: tp } = await ownSession(userId, sessionId);
  if (s.status !== "attiva") return;
  const seconds = elapsedSeconds(s);
  const missing = requiredSeconds(t.minutes, s.retry) - seconds;
  if (missing > 0) throw new UserError(`Mancano ancora ${Math.ceil(missing / 60)} minuti prima della verifica.`);
  if (!tp.questions) throw new UserError("Le domande non sono ancora pronte. Prepara prima l'argomento.");

  const past = await db
    .select({ questions: studySession.questions })
    .from(studySession)
    .innerJoin(task, eq(task.id, studySession.taskId))
    .where(eq(task.topicId, tp.id));
  const asked = new Set(past.flatMap((p) => p.questions ?? []).map((q) => q.question));
  await db
    .update(studySession)
    .set({ status: "domande", seconds, runningSince: null, questions: pick(tp.questions, asked, QUESTIONS_PER_CHECK) })
    .where(and(eq(studySession.id, sessionId), eq(studySession.status, "attiva")));
}

export async function verifySession(m: Pick<Member, "userId" | "today">, sessionId: string, answers: string[], photo: Image) {
  const { session: s, task: t, topic: tp } = await ownSession(m.userId, sessionId);
  if (s.status !== "domande" || !s.questions) throw new UserError("Questa sessione non aspetta una verifica.", 409);
  const questions = s.questions;
  if (answers.length !== questions.length || answers.some((a) => !a.trim())) throw new UserError("Rispondi a tutte le domande.");

  let result;
  try {
    result = await ask(m.userId, {
      instructions: CHECK,
      prompt: [
        `Argomento: ${tp.title}`,
        ...questions.map((q, i) =>
          [`Domanda ${i + 1}: ${q.question}`, `Risposta attesa: ${q.answer}`, quote(`risposta_${i + 1}`, answers[i]!)].join("\n"),
        ),
      ].join("\n\n"),
      images: [photo],
      schema: checkSchema,
      careful: true,
    });
    if (result.results.length !== questions.length) throw new AiError("formato");
  } catch (error) {
    // Il guasto è dell'AI, non dello studente: la giornata non conta come salto. Una AI mai collegata invece sì.
    if (error instanceof AiError && error.kind !== "non_collegata") {
      await db
        .update(task)
        .set({ status: "sospeso", suspendedOn: m.today })
        .where(and(eq(task.id, t.id), inArray(task.status, ["da_fare", "sospeso"])));
    }
    throw error;
  }

  const checks: Check[] = questions.map((q, i) => ({ ...q, given: answers[i]!, ...result.results[i]! }));
  const passed = checks.filter((c) => c.ok).length >= PASS_MARK;
  const photoNote =
    result.photo === "pertinente"
      ? null
      : result.photo === "assente"
        ? "La tua AI non ha potuto vedere la foto."
        : `La foto non c'entra con l'argomento. ${result.photoNote}`.trim();

  await db.transaction(async (tx) => {
    const [closed] = await tx
      .update(studySession)
      .set({ status: passed ? "superata" : "rifare", checks, photoNote, endedAt: new Date() })
      .where(and(eq(studySession.id, sessionId), eq(studySession.status, "domande")))
      .returning({ id: studySession.id });
    if (!closed) return;
    await tx
      .update(task)
      .set(passed ? { status: "fatto", doneAt: new Date(), suspendedOn: null } : { status: "da_fare", suspendedOn: null })
      .where(and(eq(task.id, t.id), inArray(task.status, ["da_fare", "sospeso"])));
    if (passed) {
      await tx.update(flashcard).set({ due: new Date() }).where(and(eq(flashcard.topicId, tp.id), eq(flashcard.due, NOT_STARTED)));
    }
  });
}

// --- Letture per le pagine ---

export async function tasksForToday(userId: string, today: Day) {
  const rows = await db
    .select({
      id: task.id,
      topicId: task.topicId,
      title: topic.title,
      prepared: sql<boolean>`${topic.questions} is not null`,
      kind: task.kind,
      minutes: task.minutes,
      part: task.part,
      parts: task.parts,
      status: task.status,
      carried: task.carried,
      sort: task.sort,
      examId: exam.id,
      examName: exam.name,
      examDate: exam.date,
    })
    .from(task)
    .innerJoin(topic, eq(topic.id, task.topicId))
    .innerJoin(exam, eq(exam.id, task.examId))
    .where(and(eq(task.userId, userId), eq(task.day, today), ne(task.status, "perso")));
  return sortTasks(rows);
}
export type TodayTask = Awaited<ReturnType<typeof tasksForToday>>[number];

export async function upcomingExams(userId: string, today: Day) {
  return db.select().from(exam).where(and(eq(exam.userId, userId), gte(exam.date, today))).orderBy(asc(exam.date));
}

export async function dueCards(userId: string, limit = 50) {
  return db
    .select({ id: flashcard.id, front: flashcard.front, back: flashcard.back, topic: topic.title })
    .from(flashcard)
    .innerJoin(topic, eq(topic.id, flashcard.topicId))
    .where(and(eq(flashcard.userId, userId), lte(flashcard.due, new Date())))
    .orderBy(asc(flashcard.due))
    .limit(limit);
}

export async function dueCardCount(userId: string) {
  const [r] = await db.select({ n: count() }).from(flashcard).where(and(eq(flashcard.userId, userId), lte(flashcard.due, new Date())));
  return r!.n;
}

export async function nextTask(userId: string, today: Day) {
  const [t] = await db
    .select({ day: task.day, title: topic.title })
    .from(task)
    .innerJoin(topic, eq(topic.id, task.topicId))
    .where(and(eq(task.userId, userId), gt(task.day, today), eq(task.status, "da_fare")))
    .orderBy(asc(task.day), asc(task.sort))
    .limit(1);
  return t ?? null;
}

export async function tutorContext(userId: string, topicId: string) {
  const t = await ownTopic(userId, topicId);
  return `Argomento: ${t.title}\n\n${quote("materiale", await topicText(t.source))}`;
}

export async function startedToday(userId: string, today: Day, timeZone: string) {
  const rows = await db
    .select({ at: studySession.startedAt })
    .from(studySession)
    .where(and(eq(studySession.userId, userId), gte(studySession.startedAt, new Date(Date.now() - 25 * 3600_000))));
  return rows.some((r) => localNow(r.at, timeZone).day === today);
}
