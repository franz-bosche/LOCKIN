"use server";

import { and, asc, count as rows, desc, eq, gt, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { fsrs, Rating, type Card, type Grade } from "ts-fsrs";
import { z } from "zod";
import { aiConnection, area, db, hobby, dayLog, exam, flashcard, material, pause, profile, pushSubscription, task, topic, user } from "@/db";
import { addSet, finishActivity, loadArea, removeSet, saveSheet, setActivityRunning, startActivity } from "@/lib/areas-db";
import { testKey } from "@/lib/ai/client";
import { saveConnection } from "@/lib/ai/connection";
import { AiError } from "@/lib/ai/errors";
import { isProvider } from "@/lib/ai/providers";
import { auth } from "@/lib/auth";
import { UserError } from "@/lib/errors";
import { parseSheet } from "@/lib/gym";
import { parseStages } from "@/lib/hobby";
import { closeStage, countAreas, createHobby, finishHobbySession, FULL, loadHobbies, MAX_AREAS, ownHobby, saveStages, setHobbyRunning, startHobby } from "@/lib/hobby-db";
import { isPushEndpoint, pushTo } from "@/lib/notify/push";
import { startSimulation } from "@/lib/simulation-db";
import { EARLY_CARRIED } from "@/lib/streak";
import { addCard, editCard, finishTimer, MAX_CARD_BACK, MAX_CARD_FRONT, NOT_STARTED, ownExam, removeCard, replan, setRunning, setTopicKnown, startSession, type Member } from "@/lib/study";
import { addDays, formatDay, isDay, isValidTimeZone, localNow, parseTime } from "@/lib/time";
import { requireMember, requireUser } from "@/lib/user";

export type Result = { error?: string; note?: string };

const TRY_AGAIN = "Qualcosa si è rotto da parte nostra. Riprova.";

async function attempt(run: () => Promise<unknown>): Promise<Result> {
  try {
    await run();
    return {};
  } catch (error) {
    if (error instanceof UserError || error instanceof AiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "Dati non validi." };
    console.error(error);
    return { error: TRY_AGAIN };
  }
}

async function member(): Promise<Member> {
  const m = await requireMember();
  return { userId: m.user.id, today: m.today, minutes: m.minutes, weekly: m.profile.weekly };
}

const day = z.string().refine(isDay, "Data non valida.");
const scheduleSchema = z.object({
  mainTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Scegli un orario."),
  weekly: z
    .array(z.number().int().min(0).max(12 * 60))
    .length(7)
    .refine((w) => w.some((x) => x >= 30), "Serve almeno un giorno con mezz'ora libera."),
});

// --- Profilo ---

export async function createProfile(input: { adult: boolean; timeZone: string; mainTime: string; weekly: number[]; study: boolean; gym: boolean; hobby: boolean }): Promise<Result> {
  const u = await requireUser();
  const r = await attempt(async () => {
    if (input.adult !== true) throw new UserError("Lock In è solo per maggiorenni.");
    if (!input.study && !input.gym && !input.hobby) throw new UserError("Scegli almeno una cosa da tenere sotto controllo.");
    const s = input.study ? scheduleSchema.parse(input) : { mainTime: "15:00", weekly: Array<number>(7).fill(0) };
    const timeZone = typeof input.timeZone === "string" && isValidTimeZone(input.timeZone) ? input.timeZone : "Europe/Rome";
    await db
      .insert(profile)
      .values({ userId: u.id, timeZone, ...s, study: Boolean(input.study), openFrom: localNow(new Date(), timeZone).day })
      .onConflictDoNothing();
  });
  if (r.error) return r;
  redirect(input.gym ? `/palestra${input.hobby ? "?poi=hobby" : ""}` : input.hobby ? "/hobby/nuovo" : "/collega");
}

export async function updateSchedule(input: { mainTime: string; weekly: number[] }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const s = scheduleSchema.parse(input);
    await db.update(profile).set({ ...s, study: true }).where(eq(profile.userId, m.userId));
    await replan({ ...m, weekly: s.weekly });
    revalidatePath("/", "layout");
  });
}

export async function setEmailReminders(on: boolean): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await db.update(profile).set({ emailReminders: z.boolean().parse(on) }).where(eq(profile.userId, m.userId));
    revalidatePath("/impostazioni");
  });
}

export async function deleteAccount(confirmation: string): Promise<Result> {
  const u = await requireUser();
  if (confirmation.trim().toLowerCase() !== "elimina") return { error: "Scrivi elimina per confermare." };
  await db.delete(user).where(eq(user.id, u.id));
  await auth.api.signOut({ headers: await headers() }).catch(() => {});
  redirect("/");
}

export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/");
}

// --- AI ---

export async function connectKey(input: { provider: string; apiKey: string; model: string }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const provider = input.provider;
    if (!isProvider(provider)) throw new UserError("Scegli una AI dall'elenco.");
    const apiKey = z.string().trim().min(8, "Incolla la chiave completa.").max(500).regex(/^[\x21-\x7e]+$/, "La chiave contiene caratteri non validi.").parse(input.apiKey);
    const model = z.string().trim().min(1, "Scrivi il nome del modello.").max(120).regex(/^[\w.:/@-]+$/, "Nome del modello non valido.").parse(input.model);
    const working = await testKey(provider, apiKey, model);
    await saveConnection(m.userId, { provider, apiKey, model: working });
    revalidatePath("/", "layout");
  });
}

export async function updateModel(input: { model: string; vision: boolean }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const model = z.string().trim().min(1, "Scrivi il nome del modello.").max(120).regex(/^[\w.:/@-]+$/, "Nome del modello non valido.").parse(input.model);
    await db.update(aiConnection).set({ model, vision: z.boolean().parse(input.vision), updatedAt: new Date() }).where(eq(aiConnection.userId, m.userId));
    revalidatePath("/impostazioni");
  });
}

export async function disconnectAi(): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await db.delete(aiConnection).where(eq(aiConnection.userId, m.userId));
    revalidatePath("/", "layout");
  });
}

// --- Esami ---

/** Il database è gratuito e condiviso: nessuno deve poterlo riempire da solo. */
const MAX_EXAMS = 30;
const examSchema = z.object({ name: z.string().trim().min(1, "Scrivi il nome dell'esame.").max(100), date: day });

export async function createExam(input: { name: string; date: string }): Promise<Result> {
  const m = await member();
  if (!(await requireMember()).profile.study) return { error: "Prima aggiungi lo studio da Impostazioni." };
  let id = "";
  const r = await attempt(async () => {
    const data = examSchema.parse(input);
    if (data.date <= m.today) throw new UserError("L'esame deve essere almeno domani.");
    if (data.date > addDays(m.today, 730)) throw new UserError("La data è troppo lontana.");
    id = await db.transaction(async (tx) => {
      await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, m.userId)).for("update");
      const [have] = await tx.select({ n: rows() }).from(exam).where(eq(exam.userId, m.userId));
      if (have!.n >= MAX_EXAMS) throw new UserError(`Hai già ${MAX_EXAMS} esami. Elimina quelli che non ti servono più.`);
      const [e] = await tx.insert(exam).values({ userId: m.userId, ...data }).returning({ id: exam.id });
      return e!.id;
    });
  });
  if (r.error) return r;
  redirect(`/esami/${id}`);
}

export async function moveExam(examId: string, date: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await ownExam(m.userId, examId);
    const next = day.parse(date);
    if (next <= m.today) throw new UserError("L'esame deve essere almeno domani.");
    if (next > addDays(m.today, 730)) throw new UserError("La data è troppo lontana.");
    await db.update(exam).set({ date: next }).where(eq(exam.id, examId));
    await replan(m, examId);
    revalidatePath("/", "layout");
  });
}

const openPlan = (m: Member, examId: string) =>
  db
    .select({ day: task.day, kind: task.kind, topicId: task.topicId, minutes: task.minutes })
    .from(task)
    .where(and(eq(task.userId, m.userId), eq(task.examId, examId), eq(task.status, "da_fare")))
    .orderBy(asc(task.day), asc(task.sort));

export async function replanExam(examId: string): Promise<Result> {
  const m = await member();
  let note = "";
  const r = await attempt(async () => {
    const before = await openPlan(m, examId);
    await replan(m, examId);
    const after = await openPlan(m, examId);
    const same = JSON.stringify(before) === JSON.stringify(after);
    const end = after.filter((t) => t.kind === "studio").at(-1)?.day;
    note = `${same ? "Il piano era già aggiornato." : "Piano ricalcolato."}${end ? ` Finisci di studiare ${formatDay(end)}.` : ""}`;
    revalidatePath("/", "layout");
  });
  return r.error ? r : { note };
}

export async function deleteExam(examId: string): Promise<Result> {
  const m = await member();
  const r = await attempt(async () => {
    await ownExam(m.userId, examId);
    await db.delete(exam).where(eq(exam.id, examId));
    await replan(m);
  });
  if (r.error) return r;
  redirect("/esami");
}

export async function deleteMaterial(materialId: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const [used] = await db.select({ id: topic.id }).from(topic).where(and(eq(topic.userId, m.userId), sql`${topic.source}->>'materialId' = ${materialId}`)).limit(1);
    if (used) throw new UserError("Questo materiale è già nel piano. Per toglierlo, elimina l'esame.");
    await db.delete(material).where(and(eq(material.id, materialId), eq(material.userId, m.userId)));
    revalidatePath("/esami", "layout");
  });
}

export async function markTopicKnown(topicId: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await setTopicKnown(m, topicId, true);
    revalidatePath("/", "layout");
  });
}

export async function unmarkTopicKnown(topicId: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await setTopicKnown(m, topicId, false);
    revalidatePath("/", "layout");
  });
}

// --- Sessione ---

export async function beginSession(taskId: string): Promise<Result> {
  const m = await member();
  let id = "";
  const r = await attempt(async () => {
    id = await startSession(m.userId, taskId);
  });
  if (r.error) return r;
  redirect(`/sessione/${id}`);
}

export async function beginSimulation(examId: string): Promise<Result> {
  const m = await member();
  let id = "";
  const r = await attempt(async () => {
    id = await startSimulation(m.userId, examId);
  });
  if (r.error) return r;
  redirect(`/simulazione/${id}`);
}

export async function startAhead(): Promise<Result> {
  const m = await member();
  let id = "";
  const r = await attempt(async () => {
    const taskId = await db.transaction(async (tx) => {
      await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, m.userId)).for("update");
      const [paused] = await tx
        .select({ id: pause.id })
        .from(pause)
        .where(and(eq(pause.userId, m.userId), lte(pause.from, m.today), gte(pause.to, m.today)))
        .limit(1);
      if (paused) throw new UserError("Sei in pausa: riprendi prima di portarti avanti.");

      const todayTasks = await tx
        .select({ status: task.status })
        .from(task)
        .where(and(eq(task.userId, m.userId), eq(task.day, m.today), ne(task.status, "perso")));
      if (todayTasks.some((t) => t.status !== "fatto")) throw new UserError("Chiudi prima gli impegni di oggi.");

      const [next] = await tx
        .select({ id: task.id })
        .from(task)
        .innerJoin(exam, eq(exam.id, task.examId))
        .where(and(eq(task.userId, m.userId), gt(task.day, m.today), eq(task.status, "da_fare"), gt(exam.date, m.today)))
        .orderBy(asc(task.day), asc(exam.date), asc(task.sort))
        .limit(1);
      if (!next) throw new UserError("Non ci sono altri impegni da anticipare.");

      await tx.update(task).set({ day: m.today, carried: EARLY_CARRIED }).where(and(eq(task.id, next.id), eq(task.userId, m.userId)));
      return next.id;
    });
    id = await startSession(m.userId, taskId);
  });
  if (r.error) return r;
  redirect(`/sessione/${id}`);
}

export async function toggleTimer(sessionId: string, running: boolean): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await setRunning(m.userId, sessionId, running);
    revalidatePath(`/sessione/${sessionId}`);
  });
}

export async function endTimer(sessionId: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await finishTimer(m.userId, sessionId);
    revalidatePath(`/sessione/${sessionId}`);
  });
}

// --- Palestra ---

const gymSchema = z.object({
  days: z
    .array(z.number().int().min(0).max(6))
    .min(1, "Scegli almeno un giorno.")
    .max(6, "Lascia almeno un giorno di riposo.")
    .transform((d) => [...new Set(d)].sort()),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Scegli un orario."),
  minutes: z.number().int().min(20, "Almeno 20 minuti.").max(180, "Al massimo 3 ore."),
});

export async function saveGym(input: { days: number[]; time: string; minutes: number; thenHobby?: boolean }): Promise<Result> {
  const m = await member();
  const { profile: p } = await requireMember();
  let created = false;
  const r = await attempt(async () => {
    const data = gymSchema.parse(input);
    // I giorni passati si chiudono con i giorni di allora, non con quelli nuovi.
    if (await loadArea(m.userId, "palestra", m.today)) {
      await db.update(area).set(data).where(and(eq(area.userId, m.userId), eq(area.kind, "palestra")));
    } else {
      if ((await countAreas(db, m.userId, m.today)) >= MAX_AREAS) throw new UserError(FULL);
      created = true;
      // Se l'orario di oggi è già passato si parte da domani: nessuno comincia con un salto.
      const openFrom = m.minutes < parseTime(data.time) ? m.today : addDays(m.today, 1);
      await db.insert(area).values({ userId: m.userId, kind: "palestra", ...data, openFrom }).onConflictDoNothing();
    }
    revalidatePath("/", "layout");
  });
  if (r.error || !created) return r;
  if (input.thenHobby) redirect("/hobby/nuovo");
  const [ai] = await db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, m.userId));
  redirect(p.study && !ai ? "/collega" : "/oggi");
}

/** Toglie un giorno fisso, lasciandone almeno uno. */
export async function dropGymDay(day: number): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const gym = await loadArea(m.userId, "palestra", m.today);
    const days = gym?.days.filter((d) => d !== day) ?? [];
    if (!days.length) throw new UserError("Serve almeno un giorno di palestra.");
    await db.update(area).set({ days }).where(and(eq(area.userId, m.userId), eq(area.kind, "palestra")));
    revalidatePath("/", "layout");
  });
}

export async function removeGym(): Promise<Result> {
  const m = await member();
  const r = await attempt(async () => {
    await db.delete(area).where(and(eq(area.userId, m.userId), eq(area.kind, "palestra")));
    revalidatePath("/", "layout");
  });
  if (r.error) return r;
  redirect("/oggi");
}

export async function saveGymSheet(text: string): Promise<Result> {
  const m = await member();
  const r = await attempt(async () => {
    const { workouts, error } = parseSheet(z.string().max(10_000, "La scheda è troppo lunga.").parse(text));
    if (error) throw new UserError(error);
    await saveSheet(m.userId, "palestra", workouts);
    revalidatePath("/", "layout");
  });
  if (r.error) return r;
  redirect("/palestra");
}

export async function removeGymSheet(): Promise<Result> {
  const m = await member();
  const r = await attempt(async () => {
    await saveSheet(m.userId, "palestra", null);
    revalidatePath("/", "layout");
  });
  if (r.error) return r;
  redirect("/palestra");
}

const count = z.number().int().min(0).max(20);

export async function logSet(id: string, index: number, done: number, set: { kg: number; reps: number }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const data = z
      .object({
        kg: z.number("Scrivi il peso in numeri.").min(0, "Il peso non può essere negativo.").max(600, "Controlla il peso."),
        reps: z.number("Scrivi quante ne hai fatte.").int("Scrivi un numero intero.").min(1, "Scrivi quante ne hai fatte.").max(999, "Controlla il numero."),
      })
      .parse(set);
    await addSet(m.userId, id, count.parse(index), count.parse(done), { kg: Math.round(data.kg * 100) / 100, reps: data.reps });
    revalidatePath(`/allenamento/${id}`);
  });
}

export async function undoSet(id: string, index: number, done: number): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await removeSet(m.userId, id, count.parse(index), count.parse(done));
    revalidatePath(`/allenamento/${id}`);
  });
}

export async function beginWorkout(): Promise<Result> {
  const m = await member();
  let id = "";
  const r = await attempt(async () => {
    id = await startActivity(m.userId, "palestra", m.today);
  });
  if (r.error) return r;
  redirect(`/allenamento/${id}`);
}

export async function toggleWorkout(id: string, running: boolean): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await setActivityRunning(m.userId, id, running);
    revalidatePath(`/allenamento/${id}`);
  });
}

export async function endWorkout(id: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await finishActivity(m.userId, id);
    revalidatePath("/", "layout");
  });
}

// --- Hobby ---

const weekly = z.number("Scrivi quante ore.").int().min(30, "Almeno mezz'ora a settimana.").max(40 * 60, "Al massimo 40 ore a settimana.");

export async function addHobby(input: { name: string; goal: string | null; deadline: string | null; weekly: number }): Promise<Result> {
  const m = await member();
  const { profile: p } = await requireMember();
  let id = "";
  const r = await attempt(async () => {
    const data = z
      .object({
        name: z.string().trim().min(1, "Scrivi che hobby è.").max(60),
        goal: z.string().trim().min(1, "Scrivi dove vuoi arrivare.").max(300).nullable(),
        deadline: day.nullable(),
        weekly,
      })
      .parse(input);
    if (!data.goal) data.deadline = null;
    if (data.deadline && data.deadline <= m.today) throw new UserError("La scadenza deve essere almeno domani.");
    id = await createHobby(m.userId, m.today, data);
    revalidatePath("/", "layout");
  });
  if (r.error) return r;
  const [ai] = await db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, m.userId));
  redirect(p.study && !ai ? "/collega" : `/hobby/${id}`);
}

export async function setHobbyWeekly(id: string, minutes: number): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const value = weekly.parse(minutes);
    // Le settimane passate si chiudono con le ore di allora.
    await loadHobbies(m.userId, m.today);
    await ownHobby(m.userId, id);
    await db.update(hobby).set({ weekly: value }).where(and(eq(hobby.id, id), eq(hobby.userId, m.userId)));
    revalidatePath("/", "layout");
  });
}

export async function saveHobbyStages(id: string, text: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const { stages, error } = parseStages(z.string().max(10_000, "Il testo è troppo lungo.").parse(text));
    if (error) throw new UserError(error);
    await saveStages(m.userId, id, stages);
    revalidatePath("/", "layout");
  });
}

export async function closeHobbyStage(id: string, title: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await closeStage(m.userId, id, z.string().parse(title), m.today);
    revalidatePath("/", "layout");
  });
}

export async function removeHobby(id: string): Promise<Result> {
  const m = await member();
  const r = await attempt(async () => {
    await db.delete(hobby).where(and(eq(hobby.id, id), eq(hobby.userId, m.userId)));
    revalidatePath("/", "layout");
  });
  if (r.error) return r;
  redirect("/hobby");
}

export async function beginHobby(id: string): Promise<Result> {
  const m = await member();
  let session = "";
  const r = await attempt(async () => {
    session = await startHobby(m.userId, id, m.today);
  });
  if (r.error) return r;
  redirect(`/hobby/sessione/${session}`);
}

export async function toggleHobby(id: string, running: boolean): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await setHobbyRunning(m.userId, id, running);
    revalidatePath(`/hobby/sessione/${id}`);
  });
}

export async function endHobbySession(id: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await finishHobbySession(m.userId, id);
    revalidatePath("/", "layout");
  });
}

// --- Ripasso ---

export async function reviewCard(cardId: string, grade: "again" | "hard" | "good" | "easy"): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const [c] = await db
      .select({ id: flashcard.id, state: flashcard.state })
      .from(flashcard)
      .innerJoin(topic, eq(topic.id, flashcard.topicId))
      .innerJoin(exam, eq(exam.id, topic.examId))
      .where(
        and(
          eq(flashcard.id, cardId),
          eq(flashcard.userId, m.userId),
          eq(topic.userId, m.userId),
          eq(exam.userId, m.userId),
          gte(exam.date, m.today),
          lt(flashcard.due, NOT_STARTED),
        ),
      );
    if (!c) throw new UserError("Carta non trovata.");
    const ratings: Record<"again" | "hard" | "good" | "easy", Grade> = {
      again: Rating.Again,
      hard: Rating.Hard,
      good: Rating.Good,
      easy: Rating.Easy,
    };
    const rating = ratings[z.enum(["again", "hard", "good", "easy"]).parse(grade)];
    const raw = c.state as Card;
    const state: Card = { ...raw, due: new Date(raw.due), last_review: raw.last_review ? new Date(raw.last_review) : undefined };
    const next = fsrs().next(state, new Date(), rating).card;
    await db.update(flashcard).set({ state: next, due: next.due }).where(eq(flashcard.id, cardId));
  });
}

// --- Carte ---

const cardSchema = z.object({
  front: z
    .string()
    .trim()
    .min(1, "Scrivi il fronte della carta.")
    .max(MAX_CARD_FRONT, `Massimo ${MAX_CARD_FRONT} caratteri per il fronte.`),
  back: z
    .string()
    .trim()
    .min(1, "Scrivi il retro della carta.")
    .max(MAX_CARD_BACK, `Massimo ${MAX_CARD_BACK} caratteri per il retro.`),
});

export async function createCard(input: {
  topicId: string;
  front: string;
  back: string;
  deduplicate?: boolean;
}): Promise<Result & { id?: string; created?: boolean }> {
  const m = await member();
  let created: { id: string; created: boolean } | undefined;
  const r = await attempt(async () => {
    const topicId = z.string().min(1, "Argomento non valido.").parse(input.topicId);
    const data = cardSchema.parse(input);
    const res = await addCard(m.userId, { topicId, ...data, deduplicate: Boolean(input.deduplicate) });
    created = { id: res.id, created: res.created };
    revalidatePath("/", "layout");
  });
  return r.error ? r : { ...created };
}

export async function updateCard(cardId: string, input: { front: string; back: string }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const id = z.string().min(1, "Carta non valida.").parse(cardId);
    const data = cardSchema.parse(input);
    await editCard(m.userId, id, data);
    revalidatePath("/", "layout");
  });
}

export async function deleteCard(cardId: string): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const id = z.string().min(1, "Carta non valida.").parse(cardId);
    await removeCard(m.userId, id);
    revalidatePath("/", "layout");
  });
}

// --- Salti e pause ---

const SICK_LIMIT = 2;

/** Chi stava male riavrà la serie, ma non più di due volte in 30 giorni. */
export async function explainSkip(skipped: string, reason: "voglia" | "tempo" | "difficile" | "male"): Promise<Result & { restored?: boolean }> {
  const m = await member();
  let restored = false;
  const r = await attempt(async () => {
    const d = day.parse(skipped);
    const why = z.enum(["voglia", "tempo", "difficile", "male"]).parse(reason);
    await db.transaction(async (tx) => {
      const [p] = await tx.select().from(profile).where(eq(profile.userId, m.userId)).for("update");
      const [log] = await tx.select().from(dayLog).where(and(eq(dayLog.userId, m.userId), eq(dayLog.day, d), eq(dayLog.outcome, "saltato"), isNull(dayLog.reason)));
      if (!p || !log) return;
      if (why === "male") {
        const recent = await tx
          .select({ day: dayLog.day })
          .from(dayLog)
          .where(and(eq(dayLog.userId, m.userId), eq(dayLog.reason, "male"), eq(dayLog.outcome, "pausa"), gte(dayLog.day, addDays(m.today, -30))));
        restored = recent.length < SICK_LIMIT;
      }
      await tx
        .update(dayLog)
        .set({ reason: why, ...(restored ? { outcome: "pausa" as const } : {}) })
        .where(and(eq(dayLog.userId, m.userId), eq(dayLog.day, d)));
      if (restored) {
        const streak = p.streak + log.streakBefore;
        await tx.update(profile).set({ streak, best: Math.max(p.best, streak) }).where(eq(profile.userId, m.userId));
      }
      // Dopo un'assenza lunga si risponde una volta sola: i salti precedenti si chiudono con lo stesso motivo.
      await tx.update(dayLog).set({ reason: why }).where(and(eq(dayLog.userId, m.userId), eq(dayLog.outcome, "saltato"), isNull(dayLog.reason)));
    });
  });
  // Niente revalidatePath: ricaricare subito la pagina cancellerebbe la risposta. La ricarica chi preme il bottone.
  return { ...r, restored };
}

export async function startPause(days: number): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const n = z.number().int().min(1).max(14).parse(days);
    await db.transaction(async (tx) => {
      await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, m.userId)).for("update");
      const [last] = await tx.select().from(pause).where(eq(pause.userId, m.userId)).orderBy(desc(pause.to)).limit(1);
      if (last && last.to >= m.today) throw new UserError("Sei già in pausa.");
      const windowStart = addDays(m.today, -60);
      const recent = await tx.select().from(pause).where(and(eq(pause.userId, m.userId), gte(pause.to, windowStart)));
      const used = recent.reduce((s, p) => {
        const from = p.from < windowStart ? windowStart : p.from;
        const to = p.to > m.today ? m.today : p.to;
        return to < from ? s : s + (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      }, 0);
      if (used + n > 21) throw new UserError("Hai già usato 21 giorni di pausa negli ultimi due mesi. Sposta la data dell'esame.");
      await tx.insert(pause).values({ userId: m.userId, from: m.today, to: addDays(m.today, n - 1) });
    });
    revalidatePath("/", "layout");
  });
}

/** Finisce la pausa da subito: oggi torna a contare. */
export async function endPause(): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    await db.delete(pause).where(and(eq(pause.userId, m.userId), eq(pause.from, m.today)));
    await db.update(pause).set({ to: addDays(m.today, -1) }).where(and(eq(pause.userId, m.userId), gte(pause.to, m.today)));
    revalidatePath("/", "layout");
  });
}

// --- Notifiche ---

export async function savePush(input: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const s = z
      .object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }) })
      .parse(input);
    if (!isPushEndpoint(s.endpoint)) throw new UserError("Questo browser non è supportato per le notifiche.");
    const values = { userId: m.userId, p256dh: s.keys.p256dh, auth: s.keys.auth };
    await db.insert(pushSubscription).values({ endpoint: s.endpoint, ...values }).onConflictDoUpdate({ target: pushSubscription.endpoint, set: values });
    revalidatePath("/impostazioni");
  });
}

export async function testPush(): Promise<Result> {
  const m = await member();
  return attempt(async () => {
    const n = await pushTo(m.userId, { title: "Ti trovo qui", body: "Le notifiche funzionano. Ora non hai scuse.", url: "/oggi", key: "prova" });
    if (!n) throw new UserError("La notifica non è partita. Disattiva e riattiva i permessi del browser.");
  });
}
