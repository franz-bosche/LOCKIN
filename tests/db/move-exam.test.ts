import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, exam, profile, user } from "@/db";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let currentUserId = "";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/user", () => ({
  requireUser: vi.fn(),
  requireMember: vi.fn(async () => ({
    user: { id: currentUserId },
    profile: { weekly: Array(7).fill(120) },
    today,
    minutes: 9 * 60,
  })),
}));

import { moveExam } from "@/app/actions";

async function setupExam() {
  currentUserId = "u-move";
  const initialDate = addDays(today, 20);
  await db.insert(user).values({ id: currentUserId, name: "", email: "move@example.com" });
  await db.insert(profile).values({ userId: currentUserId, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  const [created] = await db.insert(exam).values({ userId: currentUserId, name: "Analisi", date: initialDate }).returning();
  return { examId: created!.id, initialDate };
}

beforeEach(async () => {
  await db.delete(user);
});

describe("moveExam", () => {
  it("rifiuta una data oltre 730 giorni e non modifica la data salvata", async () => {
    const { examId, initialDate } = await setupExam();

    const result = await moveExam(examId, addDays(today, 731));

    expect(result).toEqual({ error: "La data è troppo lontana." });
    const [saved] = await db.select({ date: exam.date }).from(exam).where(eq(exam.id, examId));
    expect(saved!.date).toBe(initialDate);
  });

  it("accetta una data esattamente a 730 giorni e aggiorna la data salvata", async () => {
    const { examId } = await setupExam();
    const limitDate = addDays(today, 730);

    const result = await moveExam(examId, limitDate);

    expect(result).toEqual({});
    const [saved] = await db.select({ date: exam.date }).from(exam).where(eq(exam.id, examId));
    expect(saved!.date).toBe(limitDate);
  });
});
