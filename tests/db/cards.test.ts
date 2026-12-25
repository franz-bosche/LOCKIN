import { eq } from "drizzle-orm";
import { createEmptyCard, fsrs, Rating, type Card } from "ts-fsrs";
import { beforeEach, describe, expect, it } from "vitest";
import { db, exam, flashcard, profile, topic, user } from "@/db";
import {
  addCard,
  cardStatsByExam,
  dueCardCount,
  dueCards,
  editCard,
  MAX_CARDS_PER_TOPIC,
  NOT_STARTED,
  removeCard,
} from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function setupUser() {
  const id = `u-cards-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  return id;
}

async function setupExamWithTopic(userId: string, name: string, date: string, title = "Capitolo 1") {
  const [e] = await db.insert(exam).values({ userId, name, date }).returning();
  const [tp] = await db
    .insert(topic)
    .values({ userId, examId: e!.id, position: 0, title, minutes: 30, source: { materialId: "m", from: 1, to: 1 } })
    .returning();
  return { examId: e!.id, topicId: tp!.id };
}

beforeEach(async () => {
  await db.delete(user);
});

describe("dueCards, dueCardCount e cardStatsByExam", () => {
  it("esclude gli esami con data passata e li reinserisce se la data viene spostata in avanti", async () => {
    const userId = await setupUser();
    const past = await setupExamWithTopic(userId, "Storia", addDays(today, -1));
    const onDay = await setupExamWithTopic(userId, "Fisica", today);
    const future = await setupExamWithTopic(userId, "Analisi", addDays(today, 10));

    const now = new Date();
    const pastDue = new Date(now.getTime() - 60_000);
    await db.insert(flashcard).values([
      { userId, topicId: past.topicId, front: "Passato", back: "R", state: createEmptyCard(pastDue), due: pastDue },
      { userId, topicId: onDay.topicId, front: "Oggi", back: "R", state: createEmptyCard(pastDue), due: pastDue },
      { userId, topicId: future.topicId, front: "Futuro", back: "R", state: createEmptyCard(pastDue), due: pastDue },
    ]);

    expect(await dueCardCount(userId, today, undefined, now)).toBe(2);
    expect(await dueCardCount(userId, today, past.examId, now)).toBe(0);
    expect((await dueCards(userId, today, { now })).map((c) => c.front).sort()).toEqual(["Futuro", "Oggi"]);
    expect((await cardStatsByExam(userId, today, undefined, now)).map((s) => s.examId)).toEqual([onDay.examId, future.examId]);

    // Spostando l'esame passato al futuro, le sue carte tornano automaticamente nel ripasso.
    await db.update(exam).set({ date: addDays(today, 15) }).where(eq(exam.id, past.examId));
    expect(await dueCardCount(userId, today, undefined, now)).toBe(3);
    expect(await dueCardCount(userId, today, past.examId, now)).toBe(1);
  });

  it("filtra per examId, gestisce extra escludendo NOT_STARTED e ordina per scadenza", async () => {
    const userA = await setupUser();
    const userB = await setupUser();
    const a1 = await setupExamWithTopic(userA, "Analisi", addDays(today, 7));
    const a2 = await setupExamWithTopic(userA, "Fisica", addDays(today, 14));
    const b1 = await setupExamWithTopic(userB, "Chimica", addDays(today, 7));

    const now = new Date();
    const tDue = new Date(now.getTime() - 3600_000);
    const tSoon = new Date(now.getTime() + 2 * 86_400_000);
    const tLater = new Date(now.getTime() + 7 * 86_400_000);

    await db.insert(flashcard).values([
      { userId: userA, topicId: a1.topicId, front: "A1-later", back: "R", state: createEmptyCard(tLater), due: tLater },
      { userId: userA, topicId: a1.topicId, front: "A1-due", back: "R", state: createEmptyCard(tDue), due: tDue },
      { userId: userA, topicId: a1.topicId, front: "A1-soon", back: "R", state: createEmptyCard(tSoon), due: tSoon },
      { userId: userA, topicId: a1.topicId, front: "A1-not-started", back: "R", state: createEmptyCard(now), due: NOT_STARTED },
      { userId: userA, topicId: a2.topicId, front: "A2-due", back: "R", state: createEmptyCard(tDue), due: tDue },
      { userId: userB, topicId: b1.topicId, front: "B1-due", back: "R", state: createEmptyCard(tDue), due: tDue },
    ]);

    // Normale per esame: solo scadute di quell'esame.
    expect((await dueCards(userA, today, { examId: a1.examId, now })).map((c) => c.front)).toEqual(["A1-due"]);

    // Extra per esame: tutte tranne NOT_STARTED, ordinate dalla più vicina alla scadenza.
    expect((await dueCards(userA, today, { examId: a1.examId, extra: true, now })).map((c) => c.front)).toEqual([
      "A1-due",
      "A1-soon",
      "A1-later",
    ]);

    // Extra senza examId non tira dentro le carte future.
    expect((await dueCards(userA, today, { extra: true, now })).map((c) => c.front).sort()).toEqual(["A1-due", "A2-due"]);

    // Isolamento: A non vede le carte dell'esame di B.
    expect(await dueCards(userA, today, { examId: b1.examId, extra: true, now })).toEqual([]);
    expect(await dueCardCount(userA, today, b1.examId, now)).toBe(0);
  });

  it("il ripasso anticipato con ts-fsrs aggiorna lo stato senza azzerarlo", () => {
    const t0 = new Date("2027-01-01T10:00:00Z");
    const first = fsrs().next(createEmptyCard(t0), t0, Rating.Good).card;
    const second = fsrs().next(first, new Date(first.due.getTime() + 60_000), Rating.Good).card;
    // Ripasso anticipato 1 giorno dopo, prima della scadenza futura.
    const earlyAt = new Date(second.last_review!.getTime() + 86_400_000);
    expect(earlyAt.getTime()).toBeLessThan(second.due.getTime());

    const afterEarly: Card = fsrs().next(second, earlyAt, Rating.Good).card;
    expect(afterEarly.reps).toBe(second.reps + 1);
    expect(afterEarly.stability).toBeGreaterThan(0);
    expect(afterEarly.due.getTime()).toBeGreaterThan(earlyAt.getTime());
  });
});

describe("addCard, editCard e removeCard", () => {
  it("crea una carta subito scaduta, permette modifica/eliminazione e isola gli utenti", async () => {
    const userA = await setupUser();
    const userB = await setupUser();
    const a = await setupExamWithTopic(userA, "Diritto", addDays(today, 20));
    const now = new Date();

    const created = await addCard(userA, { topicId: a.topicId, front: "  Art. 2043  ", back: "  Risarcimento  ", now });
    expect(created.created).toBe(true);
    expect(await dueCardCount(userA, today, a.examId, now)).toBe(1);

    // Utente B non può aggiungere, modificare o eliminare sulle risorse di A.
    await expect(addCard(userB, { topicId: a.topicId, front: "X", back: "Y" })).rejects.toThrow(/Argomento non trovato/);
    await expect(editCard(userB, created.id, { front: "Hack", back: "Hack" })).rejects.toThrow(/Carta non trovata/);
    await expect(removeCard(userB, created.id)).rejects.toThrow(/Carta non trovata/);

    await editCard(userA, created.id, { front: "Art. 2043 c.c.", back: "Responsabilità extracontrattuale" });
    const [row] = await dueCards(userA, today, { examId: a.examId, now });
    expect(row?.front).toBe("Art. 2043 c.c.");
    expect(row?.back).toBe("Responsabilità extracontrattuale");

    await removeCard(userA, created.id);
    expect(await dueCardCount(userA, today, a.examId, now)).toBe(0);
  });

  it("evita doppioni su Salva come carta anche con due chiamate simultanee", async () => {
    const userId = await setupUser();
    const ex = await setupExamWithTopic(userId, "Analisi", addDays(today, 12));

    const results = await Promise.all([
      addCard(userId, { topicId: ex.topicId, front: "Cos'è un limite?", back: "Definizione", deduplicate: true }),
      addCard(userId, { topicId: ex.topicId, front: "Cos'è un limite?", back: "Definizione", deduplicate: true }),
    ]);

    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(results.filter((r) => !r.created)).toHaveLength(1);
    expect(results[0]!.id).toBe(results[1]!.id);
    const rows = await db.select().from(flashcard).where(eq(flashcard.topicId, ex.topicId));
    expect(rows).toHaveLength(1);
  });

  it("rispetta il limite di 60 carte per argomento anche con inserimenti concorrenti", async () => {
    const userId = await setupUser();
    const ex = await setupExamWithTopic(userId, "Chimica", addDays(today, 12));
    const now = new Date();

    await db.insert(flashcard).values(
      Array.from({ length: MAX_CARDS_PER_TOPIC - 1 }, (_, i) => ({
        userId,
        topicId: ex.topicId,
        front: `Carta ${i + 1}`,
        back: `Risposta ${i + 1}`,
        state: createEmptyCard(now),
        due: now,
      })),
    );

    const outcomes = await Promise.allSettled([
      addCard(userId, { topicId: ex.topicId, front: "Carta 60 A", back: "R" }),
      addCard(userId, { topicId: ex.topicId, front: "Carta 60 B", back: "R" }),
    ]);

    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === "rejected")).toHaveLength(1);
    const rows = await db.select().from(flashcard).where(eq(flashcard.topicId, ex.topicId));
    expect(rows).toHaveLength(MAX_CARDS_PER_TOPIC);
  });
});
