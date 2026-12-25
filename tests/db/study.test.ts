import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, dayLog, exam, flashcard, material, profile, studySession, task, topic, user, aiUsage } from "@/db";
import { saveConnection } from "@/lib/ai/connection";
import { closeUserDays } from "@/lib/days";
import { runTick } from "@/lib/notify/tick";
import { dueCardCount, finishTimer, ownSession, prepareTopic, replan, splitAndPlan, startSession, tasksForToday, tutorContext, verifySession, type Member } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const PHOTO = { mediaType: "image/jpeg", base64: "aaaa" };
let n = 0;

async function student(key = "sk-buona") {
  const id = `u${++n}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  await saveConnection(id, { provider: "openrouter", apiKey: key, model: "openrouter/free" });
  const [e] = await db.insert(exam).values({ userId: id, name: "Algoritmi", date: addDays(today, 20) }).returning();
  await db.insert(material).values({ userId: id, examId: e!.id, name: "dispensa.pdf", kind: "pdf", pages: ["uno", "due", "tre", "quattro", "cinque"] });
  return { m: { userId: id, today, minutes: 9 * 60, weekly: Array(7).fill(120) } satisfies Member, examId: e!.id };
}

/** Porta la sessione del primo impegno di oggi fino alle domande, come se il timer avesse girato. */
async function toQuestions(m: Member) {
  const [t] = await tasksForToday(m.userId, m.today);
  await prepareTopic(m.userId, t!.topicId);
  const id = await startSession(m.userId, t!.id);
  await db.update(studySession).set({ runningSince: new Date(Date.now() - 3600_000) }).where(eq(studySession.id, id));
  await finishTimer(m.userId, id);
  return { id, taskId: t!.id };
}
const status = async (id: string) => (await db.select().from(task).where(eq(task.id, id)))[0]!;

beforeEach(async () => {
  await db.delete(user);
});

describe("piano", () => {
  it("nasce dai materiali e parte da oggi", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    expect(await db.select().from(topic)).toHaveLength(5);
    const tasks = await db.select().from(task);
    expect(tasks.some((t) => t.day === today)).toBe(true);
    expect(new Set(tasks.map((t) => t.day)).size).toBe(20);
  });

  it("ricalcolare non toglie gli impegni di oggi e non cresce", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const sum = async () => (await db.select().from(task).where(eq(task.kind, "studio"))).reduce((a, t) => a + t.share, 0);
    const before = (await tasksForToday(m.userId, today)).map((t) => t.id);
    await replan({ ...m, minutes: 23 * 60 }, examId);
    await replan(m, examId);
    expect((await tasksForToday(m.userId, today)).map((t) => t.id)).toEqual(before);
    expect(await sum()).toBeCloseTo(5, 4);
  });

  it("non riusa materiali già divisi e aggiunge solo i nuovi", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    await splitAndPlan(m, examId);
    expect(await db.select().from(topic)).toHaveLength(5);
    await db.insert(material).values({ userId: m.userId, examId, name: "slide.pdf", kind: "pdf", pages: ["a", "b"] });
    await splitAndPlan(m, examId);
    const topics = await db.select().from(topic).orderBy(topic.position);
    expect(topics.length).toBe(7);
    expect(topics.at(-1)!.source.to).toBeLessThanOrEqual(2);
  });
});

describe("copertura e giorni", () => {
  const long = (n: number) => Array.from({ length: n }, (_, i) => `testo ${i + 1}`);

  it("663 pagine finiscono tutte nel piano anche se la AI si ferma alle prime cinque", async () => {
    const { m, examId } = await student();
    await db.update(material).set({ pages: long(663) });
    await splitAndPlan(m, examId);
    const topics = await db.select().from(topic).orderBy(topic.position);
    const pages = new Set(topics.flatMap((t) => Array.from({ length: t.source.to - t.source.from + 1 }, (_, i) => t.source.from + i)));
    expect(pages.size).toBe(663);
    expect(topics[0]!.title).toBe("Algoritmi e complessità");
    const tasks = await db.select().from(task);
    expect(new Set(tasks.map((t) => t.day)).size).toBe(20);
    expect(new Set(tasks.filter((t) => t.kind === "studio").map((t) => t.topicId)).size).toBe(topics.length);
  });

  it("completa un piano già fatto senza toccare gli argomenti che ci sono", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const before = (await db.select().from(topic)).map((t) => t.id);
    await db.update(material).set({ pages: long(200) });
    await splitAndPlan(m, examId);
    const after = await db.select().from(topic);
    expect(after.map((t) => t.id)).toEqual(expect.arrayContaining(before));
    expect(Math.max(...after.map((t) => t.source.to))).toBe(200);
  });

  it("due esami si dividono le ore e nessuno resta fuori", async () => {
    const { m, examId } = await student();
    await db.update(material).set({ pages: long(663) });
    await splitAndPlan(m, examId);
    const [e] = await db.insert(exam).values({ userId: m.userId, name: "Fisica", date: addDays(today, 16) }).returning();
    await db.insert(material).values({ userId: m.userId, examId: e!.id, name: "fisica.pdf", kind: "pdf", pages: long(300) });
    await splitAndPlan(m, e!.id);
    const tasks = await db.select().from(task);
    const days = (id: string) => new Set(tasks.filter((t) => t.examId === id && t.day > today).map((t) => t.day)).size;
    expect(days(e!.id)).toBe(15);
    expect(days(examId)).toBe(16); // 19 meno i 3 giorni riservati a Fisica
    const minutes = new Map<string, number>();
    for (const t of tasks) minutes.set(t.day, (minutes.get(t.day) ?? 0) + t.minutes);
    expect(Math.max(...minutes.values())).toBeLessThanOrEqual(130);
  });
});

describe("verifica", () => {
  it("non parte prima del tempo minimo", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const [t] = await tasksForToday(m.userId, today);
    await prepareTopic(m.userId, t!.topicId);
    await expect(finishTimer(m.userId, await startSession(m.userId, t!.id))).rejects.toThrow(/Mancano ancora/);
  });

  it("con due risposte giuste chiude e sblocca le carte", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const { id, taskId } = await toQuestions(m);
    expect(await dueCardCount(m.userId, m.today)).toBe(0);
    await verifySession(m, id, ["giusto", "giusto", "boh"], PHOTO);
    expect((await status(taskId)).status).toBe("fatto");
    expect(await dueCardCount(m.userId, m.today)).toBe(8);
  });

  it("con una sola giusta si rifà, con meno timer e domande nuove", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const { id, taskId } = await toQuestions(m);
    await verifySession(m, id, ["giusto", "boh", "boh"], PHOTO);
    expect((await status(taskId)).status).toBe("da_fare");
    const first = (await ownSession(m.userId, id)).session.questions!.map((q) => q.question);
    const again = await toQuestions(m);
    const second = (await ownSession(m.userId, again.id)).session;
    expect(second.retry).toBe(true);
    expect(second.questions!.some((q) => first.includes(q.question))).toBe(false);
  });

  it("se l'AI ha finito le richieste resta in sospeso e non è un salto", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const { id, taskId } = await toQuestions(m);
    await db.delete(task).where(and(eq(task.userId, m.userId), eq(task.status, "da_fare"), eq(task.day, today), eq(task.kind, "ripasso")));
    for (const t of await tasksForToday(m.userId, today)) if (t.id !== taskId) await db.delete(task).where(eq(task.id, t.id));
    await saveConnection(m.userId, { provider: "openrouter", apiKey: "sk-finita", model: "x" });
    await expect(verifySession(m, id, ["giusto", "giusto", "giusto"], PHOTO)).rejects.toMatchObject({ kind: "limite" });
    expect((await status(taskId)).status).toBe("sospeso");
    const p = await closeUserDays(m.userId, addDays(today, 1));
    expect(p!.streak).toBe(1);
    expect(await status(taskId)).toMatchObject({ day: addDays(today, 1), status: "sospeso", carried: 0 });
    expect(await startSession(m.userId, taskId)).toBe(id);
  });

  it("se il modello di Gemini è sovraccarico il materiale arriva dalla riserva", async () => {
    const { m, examId } = await student();
    await saveConnection(m.userId, { provider: "google", apiKey: "AIza-satura", model: "gemini-3.5-flash" });
    await splitAndPlan(m, examId);
    const { id } = await toQuestions(m);
    await verifySession(m, id, ["giusto", "giusto", "giusto"], PHOTO);
    expect((await ownSession(m.userId, id)).session.status).toBe("superata");
  });

  it("due preparazioni insieme costano una richiesta sola", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const [t] = await db.select().from(topic);
    await Promise.allSettled([prepareTopic(m.userId, t!.id), prepareTopic(m.userId, t!.id)]);
    expect((await db.select().from(aiUsage))[0]!.requests).toBe(2);
    expect(await db.select().from(flashcard)).toHaveLength(8);
  });
});

describe("più ore al giorno", () => {
  it("fanno finire prima lo studio senza toccare gli impegni di oggi, e i due esami restano nelle ore", async () => {
    const { m, examId } = await student();
    const [second] = await db.insert(exam).values({ userId: m.userId, name: "Fisica", date: addDays(today, 15) }).returning();
    await db.insert(material).values({ userId: m.userId, examId: second!.id, name: "b.pdf", kind: "pdf", pages: ["1", "2", "3", "4", "5"] });
    const slow = { ...m, weekly: Array(7).fill(60) };
    await splitAndPlan(slow, examId);
    await splitAndPlan(slow, second!.id);
    const look = async () => {
      const tasks = await db.select().from(task).where(eq(task.userId, m.userId));
      const perDay = new Map<string, number>();
      for (const t of tasks) perDay.set(t.day, (perDay.get(t.day) ?? 0) + t.minutes);
      return {
        today: tasks.filter((t) => t.day === today).map((t) => t.id).sort(),
        end: tasks.filter((t) => t.kind === "studio" && t.examId === examId).map((t) => t.day).sort().at(-1)!,
        max: Math.max(...[...perDay].filter(([d]) => d > today).map(([, x]) => x)),
      };
    };
    const before = await look();
    await replan({ ...m, weekly: Array(7).fill(240) }, examId);
    const after = await look();
    expect(after.end < before.end).toBe(true);
    expect(after.today).toEqual(before.today);
    expect(before.max).toBeLessThanOrEqual(60);
    expect(after.max).toBeLessThanOrEqual(240);
  });
});

describe("isolamento", () => {
  it("nessuno tocca i dati di un altro", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const { id, taskId } = await toQuestions(m);
    const [t] = await db.select().from(topic);
    const { m: other } = await student();
    await expect(splitAndPlan(other, examId)).rejects.toThrow(/non trovato/);
    await expect(prepareTopic(other.userId, t!.id)).rejects.toThrow(/non trovato/);
    await expect(tutorContext(other.userId, t!.id)).rejects.toThrow(/non trovato/);
    await expect(startSession(other.userId, taskId)).rejects.toThrow(/non trovato/);
    await expect(verifySession(other, id, ["a", "b", "c"], PHOTO)).rejects.toThrow(/non trovata/);
    expect(await tasksForToday(other.userId, today)).toEqual([]);
  });
});

describe("controllo periodico", () => {
  it("chiude il giorno una volta sola e non ripete gli avvisi", async () => {
    const { m, examId } = await student();
    await splitAndPlan(m, examId);
    const sent: string[] = [];
    const send = async (_: unknown, r: { key: string }) => void sent.push(r.key.split(":")[0]!);
    // Domani alle 9 a Roma, d'inverno o d'estate.
    const tomorrow = addDays(today, 1);
    const nine = [7, 8].map((h) => new Date(`${tomorrow}T0${h}:00:00Z`)).find((d) => localNow(d, "Europe/Rome").minutes === 540)!;
    await Promise.all([runTick(nine, send), runTick(nine, send)]);
    expect(await runTick(nine, send)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toEqual(["salto"]);
    expect(await db.select().from(dayLog)).toHaveLength(1);
    const moved = await tasksForToday(m.userId, tomorrow);
    expect(moved[0]!.carried).toBe(1);
  });
});
