import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { createEmptyCard } from "ts-fsrs";
import { db, dayLog, exam, flashcard, material, studySession, task, topic, type Check, type Question, type Source, type Tx } from "@/db";
import { ask, type Image } from "./ai/client";
import { AiError } from "./ai/errors";
import { batches, missingPages, size, slice, withoutRepeats, type Range } from "./coverage";
import { CHECK, checkSchema, quote, STUDY, studySchema, TOPICS, topicsSchema } from "./ai/prompts";
import { UserError } from "./errors";
import { balanceExams } from "./balance";
import { planExam, reviewMinutes } from "./planner";
import { buildExamIcs } from "./calendar";
import { buildCalendar, buildExamProgress, buildWeeklyHours } from "./progress";
import { EARLY_CARRIED, isEarly, PASS_MARK, QUESTIONS_PER_CHECK, requiredSeconds, sortTasks } from "./streak";
import { addDays, daysBetween, localNow, weekday, type Day } from "./time";
import { buildWeakSpots } from "./weak-spots";
import { OVERRUN, squeezeDay, squeezeFloor } from "./squeeze";
import { MAX_STRETCH_SECONDS, stopTimers } from "./timers";

export type Member = { userId: string; today: Day; minutes: number; weekly: number[] };

const TOPICS_BUDGET = 60_000;
const STUDY_BUDGET = 60_000;
const MAX_TOPICS = 40;
/** La funzione muore a 300 secondi: prima bisogna aver salvato. */
const SPLIT_MS = 270_000;
/** Le flashcard restano fuori dal ripasso finché l'argomento non è stato studiato. */
export const NOT_STARTED = new Date("9999-01-01T00:00:00Z");
const PREPARING_TIMEOUT_MS = 5 * 60_000;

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

type Stretch = Range & { material: number };
type NewTopic = Stretch & { title: string; minutes: number };

/** Tratti di ogni materiale che il piano non copre ancora. */
const uncovered = (materials: { id: string; pages: string[] }[], sources: Source[], fresh: Stretch[] = []): Stretch[] =>
  materials.flatMap((x, material) =>
    missingPages(x.pages.length, [...sources.filter((s) => s.materialId === x.id), ...fresh.filter((f) => f.material === material)]).map((r) => ({ ...r, material })),
  );

/** Divide in argomenti le pagine che il piano non copre ancora, poi lo (ri)calcola. Costa una richiesta AI ogni 250 pagine circa. */
export async function splitAndPlan(m: Member, examId: string) {
  const started = Date.now();
  const e = await ownExam(m.userId, examId);
  if (e.date <= m.today) throw new UserError("La data dell'esame è passata: spostala prima di fare il piano.");

  const materials = await db.select().from(material).where(eq(material.examId, examId)).orderBy(asc(material.createdAt));
  const existing = await db.select({ source: topic.source }).from(topic).where(eq(topic.examId, examId));
  const sources = existing.map((t) => t.source);
  const todo = uncovered(materials, sources);
  if (!todo.length) {
    if (!existing.length) throw new UserError("Carica prima i materiali.");
    return replan(m, examId);
  }

  const perTopic = Math.max(12, todo.reduce((n, r) => n + size(r), 0) / MAX_TOPICS);
  const split = async (batch: Stretch[]): Promise<NewTopic[]> => {
    const pageCount = batch.reduce((n, r) => n + size(r), 0);
    const perPage = clamp(TOPICS_BUDGET / pageCount, 60, 1200);
    const text = batch
      .map((r) => {
        const x = materials[r.material]!;
        const pages = x.pages.slice(r.from - 1, r.to).map((p, i) => `[pagina ${r.from + i}] ${p.slice(0, perPage)}`);
        return quote("materiale", `Materiale ${r.material + 1}: ${x.name}, da pagina ${r.from} a pagina ${r.to}\n${pages.join("\n")}`);
      })
      .join("\n\n");
    const { topics } = await ask(m.userId, {
      instructions: TOPICS,
      prompt: `Esame: ${e.name}\nPagine da coprire: ${pageCount}. Servono circa ${Math.ceil(pageCount / perTopic)} argomenti.\n\n${text}`,
      schema: topicsSchema,
    });
    const found = topics.slice(0, MAX_TOPICS).flatMap((t) =>
      batch
        .filter((r) => r.material === Math.round(t.material) - 1 && t.title.trim())
        .map((r) => ({ title: t.title.trim(), minutes: t.minutes, material: r.material, from: Math.max(r.from, Math.round(t.from)), to: Math.min(r.to, Math.round(t.to)) }))
        .filter((r) => r.from <= r.to),
    );
    return withoutRepeats(found).flatMap((t) => {
      const parts = slice(t);
      return parts.map((r, i) => ({
        ...t,
        ...r,
        title: parts.length > 1 ? `${t.title.slice(0, 105)} (${i + 1} di ${parts.length})` : t.title.slice(0, 120),
        minutes: clamp(Math.max(t.minutes / parts.length, size(r) * 2), 20, 180),
      }));
    });
  };
  const splitAll = async (ranges: Stretch[]) => {
    const results = await Promise.allSettled(batches(ranges).map(split));
    const found = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    const failed = results.find((r) => r.status === "rejected");
    return { found, error: failed?.reason as unknown };
  };

  const first = await splitAll(todo);
  if (!first.found.length && first.error) throw first.error;
  const rows = first.found;

  // La AI a volte si ferma ai primi capitoli: le si richiede solo ciò che manca, finché c'è tempo.
  const left = SPLIT_MS - (Date.now() - started);
  const skipped = uncovered(materials, sources, rows);
  if (skipped.length && left > 20_000) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((done) => (timer = setTimeout(done, left, null)));
    const second = await Promise.race([splitAll(skipped), timeout]);
    clearTimeout(timer);
    rows.push(...(second?.found ?? []));
  }
  // Quello che resta entra comunque nel piano, con un titolo che dice quali pagine sono.
  for (const gap of uncovered(materials, sources, rows))
    for (const r of slice(gap, 20))
      rows.push({ ...r, material: gap.material, title: `${materials[gap.material]!.name.replace(/\.\w+$/, "").slice(0, 60)}, pagine ${r.from}-${r.to}`, minutes: clamp(size(r) * 3, 20, 180) });
  // Le aggiunte tornano al loro posto; tra materiali diversi vale l'ordine di caricamento.
  if (skipped.length) rows.sort((a, b) => a.material - b.material || a.from - b.from);

  await db.transaction(async (tx) => {
    await tx.select({ id: exam.id }).from(exam).where(eq(exam.id, examId)).for("update");
    const now = await tx.select({ position: topic.position }).from(topic).where(eq(topic.examId, examId));
    // Un'altra pagina può aver finito prima: non si aggiungono doppioni.
    if (now.length === existing.length) {
      const start = Math.max(-1, ...now.map((t) => t.position)) + 1;
      await tx.insert(topic).values(
        rows.map((r, i) => ({ title: r.title, minutes: r.minutes, source: { materialId: materials[r.material]!.id, from: r.from, to: r.to } satisfies Source, userId: m.userId, examId, position: start + i })),
      );
    }
    await replanAll(tx, m, examId);
  });
}

/** Ricalcola il piano. Gli esami si dividono le ore, quindi si ricalcolano insieme. */
export async function replan(m: Member, examId?: string) {
  if (examId) await ownExam(m.userId, examId);
  await db.transaction((tx) => replanAll(tx, m, examId));
}

/** Quanto manca a ogni esame ancora da dare e come si dividono le giornate. */
async function loadBalance(tx: Pick<Tx, "select">, m: Pick<Member, "userId" | "today" | "weekly">, examId = "", parallel = false) {
  const qExams = () => tx.select({ id: exam.id, name: exam.name, date: exam.date, missingMinutes: exam.missingMinutes }).from(exam).where(eq(exam.userId, m.userId));
  const qTopics = () => tx.select({ id: topic.id, examId: topic.examId, minutes: topic.minutes, known: topic.known }).from(topic).where(eq(topic.userId, m.userId));
  const qDone = () => tx.select({ topicId: task.topicId, share: task.share }).from(task).where(and(eq(task.userId, m.userId), eq(task.status, "fatto")));
  // In transazione il client pg è uno solo: query sequenziali; sul pool (db) girano in parallelo.
  const [all, topics, done] = parallel ? await Promise.all([qExams(), qTopics(), qDone()]) : [await qExams(), await qTopics(), await qDone()];
  const doneShare = new Map<string, number>();
  for (const d of done) doneShare.set(d.topicId, (doneShare.get(d.topicId) ?? 0) + d.share);
  const topicsByExam = new Map<string, typeof topics>();
  for (const t of topics) {
    const list = topicsByExam.get(t.examId);
    if (list) list.push(t);
    else topicsByExam.set(t.examId, [t]);
  }
  const exams = all
    .filter((e) => topicsByExam.has(e.id) && (e.date > m.today || e.id === examId))
    .map((e) => {
      const mine = topicsByExam.get(e.id)!;
      return {
        ...e,
        work: mine
          .filter((t) => !t.known)
          .reduce((n, t) => n + t.minutes * Math.max(0.1, 1 - (doneShare.get(t.id) ?? 0)), 0),
        review: mine.reduce((n, t) => n + reviewMinutes(t), 0),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { exams, balance: balanceExams(exams, m.today, m.weekly) };
}

/** Stringe impegni di oggi e arretrati, di tutti gli esami insieme, nelle ore di oggi. Dice se qualcosa va rimesso nei giorni dopo. */
async function squeezeToday(tx: Tx, m: Member) {
  const rows = await tx
    .select({ task, examDate: exam.date, topicMinutes: topic.minutes, known: topic.known })
    .from(task)
    .innerJoin(exam, eq(exam.id, task.examId))
    .innerJoin(topic, eq(topic.id, task.topicId))
    .where(and(eq(task.userId, m.userId), eq(task.day, m.today), inArray(task.status, ["da_fare", "sospeso", "fatto"])));
  const mine = rows.map((r) => ({ ...r.task, ...r })).filter((t) => !isEarly(t));
  const open = mine.filter((t) => t.status !== "fatto");
  if (!open.length) return false;
  const sessions = await tx
    .select({ taskId: studySession.taskId, status: studySession.status })
    .from(studySession)
    .where(inArray(studySession.taskId, open.map((t) => t.id)));
  const busy = new Set(sessions.filter((s) => s.status === "attiva" || s.status === "domande").map((s) => s.taskId));

  // Se non ci sta tutto, resta prima l'esame più vicino.
  const ordered = sortTasks(open).sort((a, b) => a.examDate.localeCompare(b.examDate));
  const { minutes, slide } = squeezeDay(
    ordered.map((t) => ({
      id: t.id,
      minutes: t.minutes,
      floor: squeezeFloor(t.minutes, t.kind === "ripasso" ? reviewMinutes({ minutes: t.topicMinutes }) : t.topicMinutes * t.share),
      // Verifiche in attesa e sessioni aperte restano. Un "lo so già" fuori da oggi sparirebbe dal piano.
      must: t.status === "sospeso" || busy.has(t.id) || (t.known && t.kind === "studio"),
    })),
    m.weekly[weekday(m.today)] ?? 0,
    mine.filter((t) => t.status === "fatto").reduce((n, t) => n + t.minutes, 0),
  );
  for (const [id, value] of minutes) await tx.update(task).set({ minutes: value }).where(eq(task.id, id));
  if (!slide.length) return false;
  // Il ricalcolo rimette la loro parte nei giorni dopo. Chi ha già delle sessioni resta nello storico, con le ore fatte.
  const history = new Set(sessions.map((s) => s.taskId));
  const [keep, drop] = [slide.filter((id) => history.has(id)), slide.filter((id) => !history.has(id))];
  if (keep.length) await tx.update(task).set({ status: "perso" }).where(inArray(task.id, keep));
  if (drop.length) await tx.delete(task).where(inArray(task.id, drop));
  return true;
}

/** Dopo aver chiuso i giorni passati: gli arretrati entrano nelle ore di oggi, e il piano si rifà solo se non ci stanno. */
export async function fitToday(tx: Tx, m: Member) {
  await tx.select({ id: exam.id }).from(exam).where(eq(exam.userId, m.userId)).orderBy(asc(exam.id)).for("update");
  if (await squeezeToday(tx, m)) await replanAll(tx, m);
}

async function replanAll(tx: Tx, m: Member, examId = "") {
  await tx.select({ id: exam.id }).from(exam).where(eq(exam.userId, m.userId)).orderBy(asc(exam.id)).for("update");
  await squeezeToday(tx, m);
  const { exams, balance } = await loadBalance(tx, m, examId);
  const hours = (day: Day) => m.weekly[weekday(day)] ?? 0;
  const tight: typeof exams = [];
  for (const e of exams) if (await replanIn(tx, m, e.id, (day) => hours(day) * (balance.get(day)?.shares[e.id] ?? 0))) tight.push(e);
  // Chi non ci sta nella sua parte prende le ore che gli altri lasciano vuote, a partire dall'esame più vicino.
  // I giorni riservati a un altro esame non si toccano.
  if (exams.length > 1)
    for (const e of tight)
      await replanIn(tx, m, e.id, (day, busy) => {
        const focus = balance.get(day)?.focus;
        return focus && focus !== e.id ? 0 : hours(day) - busy;
      });
}

/**
 * Ricalcola i giorni futuri. Ciò che è già in programma per oggi resta (entro le ore di oggi):
 * ricalcolare non deve essere un modo per scappare dagli impegni.
 * `room` dice quanti minuti può usare l'esame in un giorno futuro, sapendo quanti ne occupano già gli altri.
 * Restituisce i minuti di studio che non ci stanno.
 */
async function replanIn(tx: Tx, m: Member, examId: string, room: (day: Day, busy: number) => number) {
  const [e] = await tx.select().from(exam).where(eq(exam.id, examId)).for("update");
  const topics = await tx.select().from(topic).where(eq(topic.examId, examId)).orderBy(asc(topic.position));
  const tasks = await tx.select().from(task).where(eq(task.examId, examId));
  const others = await tx
    .select({ day: task.day, minutes: sql<number>`sum(${task.minutes})::int` })
    .from(task)
    .where(and(eq(task.userId, m.userId), ne(task.examId, examId), gte(task.day, m.today), inArray(task.status, ["da_fare", "sospeso", "fatto"])))
    .groupBy(task.day);
  const busy = new Map(others.map((x) => [x.day, x.minutes]));
  const busyToday = busy.get(m.today) ?? 0;

  // Oggi conta ciò che gli altri esami hanno già in programma; dai giorni dopo ognuno ha la sua parte.
  const load: Record<Day, number> = { [m.today]: busyToday };
  for (let day = addDays(m.today, 1); day < e!.date; day = addDays(day, 1)) load[day] = Math.round((m.weekly[weekday(day)] ?? 0) - room(day, busy.get(day) ?? 0));
  const todayCapacity = m.weekly[weekday(m.today)] ?? 0;

  const knownIds = new Set(topics.filter((t) => t.known).map((t) => t.id));
  const isKnownDue = (t: (typeof tasks)[number]) => t.kind === "studio" && knownIds.has(t.topicId) && !isEarly(t);
  const done = tasks.filter((t) => t.status === "fatto");
  const dueToday = sortTasks(
    tasks
      .filter((t) => (t.status === "da_fare" || t.status === "sospeso") && t.day <= m.today && !(t.kind === "studio" && knownIds.has(t.topicId) && isEarly(t)))
      .map((t) => ({ ...t, examDate: e!.date })),
  );
  const kept: typeof dueToday = [];
  let keptMinutes = 0;
  let full = false;
  for (const t of dueToday) {
    if (isKnownDue(t)) {
      // Gli impegni di oggi o recuperi su un argomento "Lo so già" restano sempre da fare, anche oltre le ore di oggi:
      // siccome per i "Lo so già" remaining è 0, scartarli li farebbe sparire.
      kept.push(t);
      keptMinutes += t.minutes;
      continue;
    }
    if (full || (kept.length && keptMinutes + t.minutes > todayCapacity + OVERRUN)) {
      full = true;
      continue;
    }
    kept.push(t);
    keptMinutes += t.minutes;
  }
  // Oggi è già pieno se c'erano impegni o se la giornata sta per finire. Vale anche per quelli degli altri esami,
  // tranne al primo piano: aumentare le ore non deve aggiungere lavoro oggi e far perdere la serie.
  const hasToday = kept.length > 0 || done.some((t) => t.day === m.today) || (tasks.length > 0 && busyToday > 0);
  const leftToday = Math.max(0, 23 * 60 - m.minutes);
  load[m.today] = (load[m.today] ?? 0) + (hasToday ? todayCapacity : Math.max(0, todayCapacity - leftToday));

  const settled = [...done, ...kept];
  const remaining = new Map(
    topics.map((t) => [
      t.id,
      t.known ? 0 : Math.max(0, 1 - settled.filter((x) => x.topicId === t.id && x.kind === "studio").reduce((n, x) => n + x.share, 0)),
    ]),
  );
  const reviewed = new Set(settled.filter((x) => x.kind === "ripasso" && x.day > addDays(m.today, -3)).map((x) => x.topicId));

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
  return plan.missingMinutes;
}

/** Segna o toglie "Lo so già" su un argomento, conserva eventuali sessioni di studio e ricalcola il piano. */
export async function setTopicKnown(m: Member, topicId: string, known: boolean) {
  const t = await ownTopic(m.userId, topicId);
  await db.transaction(async (tx) => {
    // Stesso ordine di lock di replanAll per evitare deadlock.
    await tx.select({ id: exam.id }).from(exam).where(eq(exam.userId, m.userId)).orderBy(asc(exam.id)).for("update");
    await tx.update(topic).set({ known }).where(and(eq(topic.id, topicId), eq(topic.userId, m.userId)));

    if (known) {
      // "Lo so già" vale da domani: escono solo gli impegni futuri e gli anticipati (carried = -1).
      // Gli impegni di oggi o recuperi restano da fare (con le loro sessioni aperte) per non eludere la serie.
      const removableStudio = await tx
        .select({ id: task.id })
        .from(task)
        .where(
          and(
            eq(task.topicId, topicId),
            eq(task.userId, m.userId),
            eq(task.kind, "studio"),
            inArray(task.status, ["da_fare", "sospeso"]),
            or(gt(task.day, m.today), eq(task.carried, EARLY_CARRIED)),
          ),
        );
      const openIds = removableStudio.map((x) => x.id);
      if (openIds.length) {
        await tx
          .update(studySession)
          .set({ status: "annullata", runningSince: null, endedAt: new Date() })
          .where(and(eq(studySession.userId, m.userId), inArray(studySession.taskId, openIds), inArray(studySession.status, ["attiva", "domande"])));

        const withSessions = new Set(
          (await tx.select({ taskId: studySession.taskId }).from(studySession).where(inArray(studySession.taskId, openIds))).map((r) => r.taskId),
        );
        const keepHistory = openIds.filter((id) => withSessions.has(id));
        const removable = openIds.filter((id) => !withSessions.has(id));
        if (keepHistory.length) {
          await tx.update(task).set({ status: "perso", suspendedOn: null }).where(inArray(task.id, keepHistory));
        }
        if (removable.length) {
          await tx.delete(task).where(inArray(task.id, removable));
        }
      }
    }

    await replanAll(tx, m, t.examId);
  });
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

    await stopTimers(tx, userId);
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
  if (running) await stopTimers(db, userId);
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

/** Riepilogo esami per /esami: esclude dal totale solo i task messi a "perso" prima della data d'esame (es. da "Lo so già"). */
export type StudyOverview = {
  /** Dal più vicino al più lontano. */
  exams: { id: string; name: string; date: Day; daysLeft: number; todayMinutes: number; missingMinutes: number; /** Ultimo giorno di studio nuovo, poi solo ripassi. */ studyEnd: Day | null; /** Primo giorno dedicato solo a questo esame. */ focusFrom: Day | null }[];
  /** Un elemento per ogni giorno da oggi alla vigilia dell'ultimo esame. `focus` è l'esame a cui è riservato il giorno. */
  days: { day: Day; focus: string | null; parts: { examId: string; minutes: number }[] }[];
};

/** Visione d'insieme: a quale esame si lavora ogni giorno e da quando conta uno solo. */
export async function studyOverview(m: Pick<Member, "userId" | "today" | "weekly">): Promise<StudyOverview> {
  const [{ exams, balance }, tasks] = await Promise.all([
    loadBalance(db, m, "", true),
    db
      .select({ examId: task.examId, day: task.day, kind: task.kind, status: task.status, minutes: task.minutes })
      .from(task)
      .where(and(eq(task.userId, m.userId), gte(task.day, m.today), inArray(task.status, ["da_fare", "sospeso", "fatto"])))
      .orderBy(asc(task.day)),
  ]);
  const minutesByExamDay = new Map<string, number>();
  const studyEndByExam = new Map<string, Day>();
  for (const t of tasks) {
    const key = `${t.examId}:${t.day}`;
    minutesByExamDay.set(key, (minutesByExamDay.get(key) ?? 0) + t.minutes);
    if (t.kind === "studio" && t.status !== "fatto") studyEndByExam.set(t.examId, t.day);
  }
  const minutes = (examId: string, day: Day) => minutesByExamDay.get(`${examId}:${day}`) ?? 0;
  const days = [...balance.keys()].sort();
  const focusFromByExam = new Map<string, Day>();
  for (const d of days) {
    const f = balance.get(d)!.focus;
    if (f && !focusFromByExam.has(f)) focusFromByExam.set(f, d);
  }
  return {
    exams: exams.map((e) => ({
      id: e.id,
      name: e.name,
      date: e.date,
      daysLeft: daysBetween(m.today, e.date),
      todayMinutes: minutes(e.id, m.today),
      missingMinutes: e.missingMinutes,
      studyEnd: studyEndByExam.get(e.id) ?? null,
      focusFrom: focusFromByExam.get(e.id) ?? null,
    })),
    days: days.map((day) => ({
      day,
      focus: balance.get(day)!.focus,
      parts: exams.map((e) => ({ examId: e.id, minutes: minutes(e.id, day) })).filter((p) => p.minutes > 0),
    })),
  };
}

export async function examSummaries(userId: string) {
  return db
    .select({
      id: exam.id,
      name: exam.name,
      date: exam.date,
      total: sql<number>`count(*) filter (where ${task.id} is not null and not (${task.status} = 'perso' and ${task.day} < ${exam.date}))::int`,
      done: sql<number>`count(*) filter (where ${task.status} = 'fatto')::int`,
    })
    .from(exam)
    .leftJoin(task, eq(task.examId, exam.id))
    .where(eq(exam.userId, userId))
    .groupBy(exam.id)
    .orderBy(desc(exam.date));
}

export const MAX_CARDS_PER_TOPIC = 60;
export const MAX_CARD_FRONT = 300;
export const MAX_CARD_BACK = 1000;

export async function dueCards(
  userId: string,
  today: Day,
  opts?: { examId?: string; extra?: boolean; limit?: number; now?: Date },
) {
  const now = opts?.now ?? new Date();
  const limit = opts?.limit ?? 50;
  const extra = Boolean(opts?.extra && opts?.examId);
  const conds = [
    eq(flashcard.userId, userId),
    eq(topic.userId, userId),
    eq(exam.userId, userId),
    gte(exam.date, today),
    extra ? lt(flashcard.due, NOT_STARTED) : lte(flashcard.due, now),
  ];
  if (opts?.examId) conds.push(eq(exam.id, opts.examId));
  return db
    .select({
      id: flashcard.id,
      front: flashcard.front,
      back: flashcard.back,
      topic: topic.title,
      examId: exam.id,
      examName: exam.name,
    })
    .from(flashcard)
    .innerJoin(topic, eq(topic.id, flashcard.topicId))
    .innerJoin(exam, eq(exam.id, topic.examId))
    .where(and(...conds))
    .orderBy(asc(flashcard.due), asc(flashcard.id))
    .limit(limit);
}

export async function dueCardCount(userId: string, today: Day, examId?: string, now = new Date()) {
  const conds = [
    eq(flashcard.userId, userId),
    eq(topic.userId, userId),
    eq(exam.userId, userId),
    gte(exam.date, today),
    lte(flashcard.due, now),
  ];
  if (examId) conds.push(eq(exam.id, examId));
  const [r] = await db
    .select({ n: count() })
    .from(flashcard)
    .innerJoin(topic, eq(topic.id, flashcard.topicId))
    .innerJoin(exam, eq(exam.id, topic.examId))
    .where(and(...conds));
  return r!.n;
}

export async function cardStatsByExam(userId: string, today: Day, examId?: string, now = new Date()) {
  const conds = [
    eq(flashcard.userId, userId),
    eq(topic.userId, userId),
    eq(exam.userId, userId),
    gte(exam.date, today),
    lt(flashcard.due, NOT_STARTED),
  ];
  if (examId) conds.push(eq(exam.id, examId));
  return db
    .select({
      examId: exam.id,
      examName: exam.name,
      examDate: exam.date,
      due: sql<number>`count(*) filter (where ${flashcard.due} <= ${now})::int`,
      ready: sql<number>`count(*)::int`,
    })
    .from(flashcard)
    .innerJoin(topic, eq(topic.id, flashcard.topicId))
    .innerJoin(exam, eq(exam.id, topic.examId))
    .where(and(...conds))
    .groupBy(exam.id, exam.name, exam.date)
    .orderBy(asc(exam.date));
}

/** Aggiunge una carta personale a un argomento: è subito da ripassare (due = adesso), anche se l'argomento non è stato studiato. */
export async function addCard(
  userId: string,
  input: { topicId: string; front: string; back: string; deduplicate?: boolean; now?: Date },
) {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || front.length > MAX_CARD_FRONT) throw new UserError(`Il fronte deve avere tra 1 e ${MAX_CARD_FRONT} caratteri.`);
  if (!back || back.length > MAX_CARD_BACK) throw new UserError(`Il retro deve avere tra 1 e ${MAX_CARD_BACK} caratteri.`);
  const now = input.now ?? new Date();

  return db.transaction(async (tx) => {
    const [tp] = await tx
      .select({ id: topic.id, examId: topic.examId })
      .from(topic)
      .where(and(eq(topic.id, input.topicId), eq(topic.userId, userId)))
      .for("update");
    if (!tp) throw new UserError("Argomento non trovato.", 404);

    if (input.deduplicate) {
      const [existing] = await tx
        .select({ id: flashcard.id })
        .from(flashcard)
        .where(and(eq(flashcard.topicId, tp.id), eq(flashcard.userId, userId), eq(flashcard.front, front)))
        .limit(1);
      if (existing) return { id: existing.id, created: false, examId: tp.examId };
    }

    const [have] = await tx.select({ n: count() }).from(flashcard).where(eq(flashcard.topicId, tp.id));
    if (have!.n >= MAX_CARDS_PER_TOPIC) {
      throw new UserError(`Questo argomento ha già ${MAX_CARDS_PER_TOPIC} carte. Eliminane qualcuna prima di aggiungerne altre.`);
    }

    const [inserted] = await tx
      .insert(flashcard)
      .values({ userId, topicId: tp.id, front, back, state: createEmptyCard(now), due: now })
      .returning({ id: flashcard.id });
    return { id: inserted!.id, created: true, examId: tp.examId };
  });
}

export async function editCard(userId: string, cardId: string, input: { front: string; back: string }) {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || front.length > MAX_CARD_FRONT) throw new UserError(`Il fronte deve avere tra 1 e ${MAX_CARD_FRONT} caratteri.`);
  if (!back || back.length > MAX_CARD_BACK) throw new UserError(`Il retro deve avere tra 1 e ${MAX_CARD_BACK} caratteri.`);

  const [updated] = await db
    .update(flashcard)
    .set({ front, back })
    .where(and(eq(flashcard.id, cardId), eq(flashcard.userId, userId)))
    .returning({ id: flashcard.id, topicId: flashcard.topicId });
  if (!updated) throw new UserError("Carta non trovata.", 404);
  return updated;
}

export async function removeCard(userId: string, cardId: string) {
  const [deleted] = await db
    .delete(flashcard)
    .where(and(eq(flashcard.id, cardId), eq(flashcard.userId, userId)))
    .returning({ id: flashcard.id, topicId: flashcard.topicId });
  if (!deleted) throw new UserError("Carta non trovata.", 404);
  return deleted;
}

export async function nextTask(userId: string, today: Day) {
  const [t] = await db
    .select({
      day: task.day,
      title: topic.title,
      kind: task.kind,
      minutes: task.minutes,
      part: task.part,
      parts: task.parts,
      examName: exam.name,
    })
    .from(task)
    .innerJoin(topic, eq(topic.id, task.topicId))
    .innerJoin(exam, eq(exam.id, task.examId))
    .where(and(eq(task.userId, userId), gt(task.day, today), eq(task.status, "da_fare"), gt(exam.date, today)))
    .orderBy(asc(task.day), asc(exam.date), asc(task.sort))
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

/** Dati per la pagina Progressi: calendario 60 giorni, ore settimanali (incluse sessioni annullate) e argomenti chiusi per esame. */
export async function progressFor(userId: string, today: Day, timeZone: string, now = new Date()) {
  const calendarFrom = addDays(today, -59);
  const sessionsFrom = new Date(now.getTime() - 65 * 86_400_000);
  const [logs, sessions, exams, topics, tasks] = await Promise.all([
    db
      .select({ day: dayLog.day, outcome: dayLog.outcome })
      .from(dayLog)
      .where(and(eq(dayLog.userId, userId), gte(dayLog.day, calendarFrom), lte(dayLog.day, today))),
    db
      .select({ startedAt: studySession.startedAt, seconds: studySession.seconds, runningSince: studySession.runningSince })
      .from(studySession)
      .where(and(eq(studySession.userId, userId), gte(studySession.startedAt, sessionsFrom))),
    db.select({ id: exam.id, name: exam.name, date: exam.date }).from(exam).where(eq(exam.userId, userId)).orderBy(asc(exam.date)),
    db.select({ id: topic.id, examId: topic.examId, known: topic.known }).from(topic).where(eq(topic.userId, userId)),
    db
      .select({ topicId: task.topicId, kind: task.kind, status: task.status, share: task.share })
      .from(task)
      .where(eq(task.userId, userId)),
  ]);

  return {
    calendar: buildCalendar(today, logs, 60),
    weekly: buildWeeklyHours(
      sessions.map((s) => ({ startedAt: s.startedAt, seconds: elapsedSeconds(s, now) })),
      today,
      timeZone,
      8,
    ),
    exams: buildExamProgress(exams, topics, tasks),
  };
}

/** Punti deboli di un esame dalle verifiche ("superata" e "rifare"), filtrando per utente su ogni tabella. */
export async function weakSpotsForExam(userId: string, examId: string, opts?: { verified?: boolean }) {
  if (!opts?.verified) await ownExam(userId, examId);
  const rows = await db
    .select({
      topicId: topic.id,
      topicTitle: topic.title,
      startedAt: studySession.startedAt,
      endedAt: studySession.endedAt,
      checks: studySession.checks,
    })
    .from(studySession)
    .innerJoin(task, eq(task.id, studySession.taskId))
    .innerJoin(topic, eq(topic.id, task.topicId))
    .where(
      and(
        eq(studySession.userId, userId),
        eq(task.userId, userId),
        eq(topic.userId, userId),
        eq(task.examId, examId),
        inArray(studySession.status, ["superata", "rifare"]),
        isNotNull(studySession.checks),
      ),
    );
  return buildWeakSpots(rows);
}

/** Genera il file .ics con gli impegni aperti (da_fare/sospeso) da oggi in poi per un esame dell'utente. */
export async function calendarForExam(userId: string, examId: string, today: Day, mainTime: string, timeZone: string, now = new Date()) {
  const e = await ownExam(userId, examId);
  const rows = await db
    .select({
      day: task.day,
      kind: task.kind,
      title: topic.title,
      minutes: task.minutes,
      part: task.part,
      parts: task.parts,
    })
    .from(task)
    .innerJoin(topic, eq(topic.id, task.topicId))
    .where(
      and(
        eq(task.userId, userId),
        eq(topic.userId, userId),
        eq(task.examId, examId),
        gte(task.day, today),
        inArray(task.status, ["da_fare", "sospeso"]),
      ),
    )
    .orderBy(asc(task.day), asc(task.sort));

  return {
    examName: e.name,
    ics: buildExamIcs({ examId: e.id, examName: e.name, mainTime, timeZone, tasks: rows, now }),
  };
}
