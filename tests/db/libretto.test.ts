import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, exam, profile, task, topic, user } from "@/db";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const weekly = Array(7).fill(120);
let current = "a";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/user", () => ({
  requireUser: vi.fn(),
  requireMember: async () => ({ user: { id: current }, profile: { study: true, weekly }, today, minutes: 540 }),
}));

import { addPastExam, clearOutcome, createExam, moveExam, saveOutcome } from "@/app/actions";
import { awaitingResult, loadLibretto } from "@/lib/libretto-db";

const yesterday = addDays(today, -1);
const add = async (userId: string, date: string, name = "Analisi") => (await db.insert(exam).values({ userId, name, date }).returning())[0]!.id;
const read = async (id: string) => (await db.select().from(exam).where(eq(exam.id, id)))[0]!;

beforeEach(async () => {
  current = "a";
  await db.delete(user);
  for (const id of ["a", "b"]) {
    await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
    await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly, openFrom: today });
  }
});

describe("esito di un esame", () => {
  it("si salva dal giorno dell'esame in poi, si corregge e si toglie", async () => {
    const id = await add("a", today);
    expect(await saveOutcome(id, { result: "30L", cfu: 9 })).toEqual({});
    expect(await read(id)).toMatchObject({ outcome: "superato", grade: 30, laude: true, cfu: 9 });
    expect(await saveOutcome(id, { result: "ID", cfu: 3 })).toEqual({});
    expect(await read(id)).toMatchObject({ outcome: "idoneo", grade: null, laude: false, cfu: 3 });
    expect(await clearOutcome(id)).toEqual({});
    expect(await read(id)).toMatchObject({ outcome: null, grade: null, laude: false });
  });

  it("rifiuta esami futuri, voti e CFU sbagliati", async () => {
    const future = await add("a", addDays(today, 1));
    expect((await saveOutcome(future, { result: "28", cfu: 9 })).error).toContain("non c'è ancora stato");
    const past = await add("a", yesterday);
    expect((await saveOutcome(past, { result: "17", cfu: 9 })).error).toBe("Scegli il voto.");
    for (const cfu of [0, 61, 1.5, Number.NaN]) expect((await saveOutcome(past, { result: "28", cfu })).error).toBeTruthy();
    expect((await read(past)).outcome).toBeNull();
  });

  it("non tocca né mostra gli esami degli altri", async () => {
    const id = await add("b", yesterday);
    expect((await saveOutcome(id, { result: "18", cfu: 6 })).error).toBe("Esame non trovato.");
    current = "b";
    await saveOutcome(id, { result: "27", cfu: 6 });
    current = "a";
    await clearOutcome(id);
    expect(await read(id)).toMatchObject({ outcome: "superato", grade: 27 });
    expect(await loadLibretto("a")).toEqual([]);
    expect(await loadLibretto("b")).toHaveLength(1);
  });

  it("chiede com'è andata solo per gli esami dati da poco e senza esito", async () => {
    await add("a", today, "Oggi");
    await add("a", addDays(today, -31), "Vecchio");
    await add("b", yesterday, "Di un altro");
    const id = await add("a", yesterday, "Ieri");
    expect((await awaitingResult("a", today)).map((e) => e.name)).toEqual(["Ieri"]);
    await saveOutcome(id, { result: "25", cfu: 6 });
    expect(await awaitingResult("a", today)).toEqual([]);
  });

  it("al nuovo appello cancella l'esito, tiene il già chiuso e ripianifica solo il resto", async () => {
    const id = await add("a", yesterday);
    const [closed, open] = await db
      .insert(topic)
      .values(["Limiti", "Integrali"].map((title, position) => ({ userId: "a", examId: id, position, title, minutes: 60, source: { materialId: "m", from: 1, to: 1 } })))
      .returning();
    const base = { userId: "a", examId: id, kind: "studio" as const, day: addDays(today, -5), minutes: 60, share: 1, sort: 0 };
    await db.insert(task).values([
      { ...base, topicId: closed!.id, status: "fatto" },
      { ...base, topicId: open!.id, status: "perso" },
    ]);
    await saveOutcome(id, { result: "18", cfu: 9 });

    expect(await moveExam(id, addDays(today, 20))).toEqual({});
    expect(await read(id)).toMatchObject({ date: addDays(today, 20), outcome: null, grade: null, cfu: 9 });
    const study = await db.select().from(task).where(and(eq(task.examId, id), eq(task.kind, "studio"), eq(task.status, "da_fare")));
    expect(study.length).toBeGreaterThan(0);
    expect(new Set(study.map((t) => t.topicId))).toEqual(new Set([open!.id]));
  });
});

describe("esami dati prima di Lock In", () => {
  const input = { name: "Fisica", date: addDays(today, -400), result: "26", cfu: 6 };

  it("entrano nel libretto, dal più recente", async () => {
    expect(await addPastExam(input)).toEqual({});
    expect(await addPastExam({ ...input, name: "Chimica", date: yesterday })).toEqual({});
    expect((await loadLibretto("a")).map((e) => [e.name, e.grade, e.cfu])).toEqual([["Chimica", 26, 6], ["Fisica", 26, 6]]);
    expect((await addPastExam({ ...input, date: addDays(today, 1) })).error).toContain("già dati");
  });

  it("non tolgono posto agli esami da dare, ma hanno un tetto anche con due richieste insieme", async () => {
    const passed = { userId: "a", name: "E", date: yesterday, outcome: "superato" as const, grade: 20, cfu: 6 };
    await db.insert(exam).values(Array(58).fill(passed));
    expect(await createExam({ name: "Uno", date: addDays(today, 9) })).toBeUndefined();
    const both = await Promise.all([addPastExam(input), addPastExam(input)]);
    expect(both.filter((r) => r.error?.includes("60 esami"))).toHaveLength(1);
    expect(await db.$count(exam, eq(exam.userId, "a"))).toBe(60);
  });
});
