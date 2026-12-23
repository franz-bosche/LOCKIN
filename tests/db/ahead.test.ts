import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, exam, profile, studySession, task, topic, user } from "@/db";
import { closeUserDays } from "@/lib/days";
import { runTick } from "@/lib/notify/tick";
import { EARLY_CARRIED } from "@/lib/streak";
import { nextTask } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let currentUserId = "";
let currentDay = today;
const redirectMock = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (...args: unknown[]) => redirectMock(...args) }));
vi.mock("@/lib/user", () => ({
  requireUser: vi.fn(),
  requireMember: vi.fn(async () => ({
    user: { id: currentUserId },
    profile: { weekly: Array(7).fill(120) },
    today: currentDay,
    minutes: 9 * 60,
  })),
}));

import { startAhead } from "@/app/actions";

let seq = 0;

async function setupUser(todayStatus: "fatto" | "da_fare" = "fatto", futureCount = 2) {
  const id = `u-ahead-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  const [e] = await db.insert(exam).values({ userId: id, name: "Analisi", date: addDays(today, 20) }).returning();
  const [t0] = await db
    .insert(topic)
    .values({ userId: id, examId: e!.id, position: 0, title: "Limiti", minutes: 30, source: { materialId: "m", from: 1, to: 1 } })
    .returning();
  const [todayTask] = await db
    .insert(task)
    .values({
      userId: id,
      examId: e!.id,
      topicId: t0!.id,
      kind: "studio",
      day: today,
      minutes: 30,
      sort: 0,
      status: todayStatus,
      doneAt: todayStatus === "fatto" ? new Date() : null,
    })
    .returning();

  const futureTasks: (typeof task.$inferSelect)[] = [];
  for (let i = 1; i <= futureCount; i++) {
    const [tp] = await db
      .insert(topic)
      .values({ userId: id, examId: e!.id, position: i, title: `Argomento ${i}`, minutes: 30, source: { materialId: "m", from: i + 1, to: i + 1 } })
      .returning();
    const [ft] = await db
      .insert(task)
      .values({
        userId: id,
        examId: e!.id,
        topicId: tp!.id,
        kind: "studio",
        day: addDays(today, i),
        minutes: 30,
        sort: i,
        status: "da_fare",
      })
      .returning();
    futureTasks.push(ft!);
  }
  return { userId: id, todayTask: todayTask!, futureTasks };
}

beforeEach(async () => {
  currentDay = today;
  redirectMock.mockReset();
  await db.delete(user);
});

describe("startAhead", () => {
  it("sposta il prossimo impegno futuro a oggi con carried = EARLY_CARRIED e avvia la sessione", async () => {
    const { userId, futureTasks } = await setupUser("fatto", 2);
    currentUserId = userId;

    const r = await startAhead();
    expect(r).toBeUndefined();
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock.mock.calls[0]![0]).toMatch(/^\/sessione\//);

    const [moved] = await db.select().from(task).where(eq(task.id, futureTasks[0]!.id));
    expect(moved).toMatchObject({ day: today, carried: EARLY_CARRIED, status: "da_fare" });
    const [second] = await db.select().from(task).where(eq(task.id, futureTasks[1]!.id));
    expect(second!.day).toBe(addDays(today, 2));

    const sessions = await db.select().from(studySession).where(eq(studySession.userId, userId));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.taskId).toBe(futureTasks[0]!.id);
  });

  it("rifiuta se oggi c'è ancora un impegno aperto", async () => {
    const { userId, futureTasks } = await setupUser("da_fare", 1);
    currentUserId = userId;

    const r = await startAhead();
    expect(r).toEqual({ error: "Chiudi prima gli impegni di oggi." });
    expect(redirectMock).not.toHaveBeenCalled();

    const [untouched] = await db.select().from(task).where(eq(task.id, futureTasks[0]!.id));
    expect(untouched).toMatchObject({ day: addDays(today, 1), carried: 0 });
  });

  it("due chiamate simultanee spostano un solo impegno", async () => {
    const { userId, futureTasks } = await setupUser("fatto", 2);
    currentUserId = userId;

    // Due connessioni già aperte: altrimenti la seconda richiesta parte in ritardo e la gara non avviene.
    await Promise.all([db.execute(sql`select pg_sleep(0.05)`), db.execute(sql`select pg_sleep(0.05)`)]);

    const results = await Promise.all([startAhead(), startAhead()]);
    expect(results.filter((r) => !r?.error)).toHaveLength(1);
    expect(results.filter((r) => r?.error === "Chiudi prima gli impegni di oggi.")).toHaveLength(1);

    const [first] = await db.select().from(task).where(eq(task.id, futureTasks[0]!.id));
    const [second] = await db.select().from(task).where(eq(task.id, futureTasks[1]!.id));
    expect(first).toMatchObject({ day: today, carried: EARLY_CARRIED });
    expect(second).toMatchObject({ day: addDays(today, 2), carried: 0 });
  });

  it("un utente non vede né sposta l'impegno futuro di un altro", async () => {
    const a = await setupUser("fatto", 0);
    const b = await setupUser("fatto", 1);
    currentUserId = a.userId;

    expect(await nextTask(a.userId, today)).toBeNull();
    const r = await startAhead();
    expect(r).toEqual({ error: "Non ci sono altri impegni da anticipare." });

    const [bTask] = await db.select().from(task).where(eq(task.id, b.futureTasks[0]!.id));
    expect(bTask).toMatchObject({ day: addDays(today, 1), carried: 0 });
  });

  it("nessun promemoria serale per un impegno anticipato aperto", async () => {
    const { userId } = await setupUser("fatto", 1);
    currentUserId = userId;
    await startAhead();

    const sent: string[] = [];
    const send = async (_: unknown, r: { key: string }) => void sent.push(r.key);
    // Oggi alle 21:30 a Roma, d'inverno o d'estate.
    const evening = [19, 20]
      .map((h) => new Date(`${today}T${h}:30:00Z`))
      .find((d) => localNow(d, "Europe/Rome").minutes === 21 * 60 + 30)!;

    await runTick(evening, send);
    expect(sent).toEqual([]);
  });

  it("in un giorno vuoto anticipa il successivo e, se chiuso, la serie cresce di 1", async () => {
    const { userId, futureTasks } = await setupUser("fatto", 2);
    currentUserId = userId;

    // Chiudo anche l'impegno di domani oggi, così domani è un giorno vuoto.
    await startAhead();
    await db.update(task).set({ status: "fatto", doneAt: new Date() }).where(eq(task.id, futureTasks[0]!.id));

    const day1 = addDays(today, 1);
    const p1 = await closeUserDays(userId, day1);
    expect(p1!.streak).toBe(1);

    // Nel giorno vuoto anticipo l'impegno successivo e lo chiudo.
    currentDay = day1;
    const r = await startAhead();
    expect(r).toBeUndefined();
    const [moved] = await db.select().from(task).where(eq(task.id, futureTasks[1]!.id));
    expect(moved).toMatchObject({ day: day1, carried: EARLY_CARRIED, status: "da_fare" });

    await db.update(task).set({ status: "fatto", doneAt: new Date() }).where(eq(task.id, futureTasks[1]!.id));

    const p2 = await closeUserDays(userId, addDays(today, 2));
    expect(p2!.streak).toBe(p1!.streak + 1);
  });

  it("in un giorno vuoto un anticipato lasciato aperto lascia la serie uguale", async () => {
    const { userId, futureTasks } = await setupUser("fatto", 2);
    currentUserId = userId;

    await startAhead();
    await db.update(task).set({ status: "fatto", doneAt: new Date() }).where(eq(task.id, futureTasks[0]!.id));

    const day1 = addDays(today, 1);
    const p1 = await closeUserDays(userId, day1);
    expect(p1!.streak).toBe(1);

    // Nel giorno vuoto anticipo ma lascio aperto.
    currentDay = day1;
    const r = await startAhead();
    expect(r).toBeUndefined();

    const p2 = await closeUserDays(userId, addDays(today, 2));
    expect(p2!.streak).toBe(p1!.streak);
  });
});
