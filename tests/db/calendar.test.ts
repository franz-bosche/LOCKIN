import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, exam, profile, task, topic, user } from "@/db";
import { calendarForExam } from "@/lib/study";
import { addDays, localNow } from "@/lib/time";

let mockedUserId: string | null = null;

vi.mock("@/lib/user", () => ({
  getUser: vi.fn(async () => (mockedUserId ? { id: mockedUserId } : null)),
  findMember: vi.fn(),
}));

import { GET } from "@/app/api/calendario/[id]/route";

const { day: today } = localNow(new Date(), "Europe/Rome");
let seq = 0;

async function setupExam() {
  const id = `u-cal-${++seq}`;
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });
  const [e] = await db.insert(exam).values({ userId: id, name: "Probabilità", date: addDays(today, 20) }).returning();
  const [tp] = await db
    .insert(topic)
    .values({ userId: id, examId: e!.id, position: 0, title: "Variabili casuali", minutes: 45, source: { materialId: "m", from: 1, to: 1 } })
    .returning();
  await db.insert(task).values([
    { userId: id, examId: e!.id, topicId: tp!.id, kind: "studio", day: addDays(today, -1), minutes: 30, share: 0.25, sort: 0, status: "da_fare" },
    { userId: id, examId: e!.id, topicId: tp!.id, kind: "studio", day: today, minutes: 30, share: 0.25, sort: 1, status: "fatto" },
    { userId: id, examId: e!.id, topicId: tp!.id, kind: "studio", day: addDays(today, 1), minutes: 45, share: 0.5, sort: 2, status: "da_fare" },
    { userId: id, examId: e!.id, topicId: tp!.id, kind: "studio", day: addDays(today, 2), minutes: 30, share: 0, sort: 3, status: "perso" },
  ]);
  return { userId: id, examId: e!.id };
}

beforeEach(async () => {
  mockedUserId = null;
  await db.delete(user);
});

describe("calendarForExam e /api/calendario/[id]", () => {
  it("esporta solo gli impegni aperti da oggi in poi e isola gli utenti", async () => {
    const a = await setupExam();
    const b = await setupExam();

    const res = await calendarForExam(a.userId, a.examId, today, "15:00", "Europe/Rome");
    const events = res.ics.match(/BEGIN:VEVENT/g) ?? [];
    expect(events).toHaveLength(1);
    expect(res.ics).toContain(`UID:${a.examId}-${addDays(today, 1)}@lockin`);
    expect(res.ics).toContain("Variabili casuali");

    // Isolamento: A non può scaricare il calendario dell'esame di B.
    await expect(calendarForExam(a.userId, b.examId, today, "15:00", "Europe/Rome")).rejects.toThrow(/Esame non trovato/);
  });

  it("rifiuta con 401 l'accesso senza login", async () => {
    mockedUserId = null;
    const response = await GET(new Request("http://localhost/api/calendario/x"), { params: Promise.resolve({ id: "x" }) });
    expect(response.status).toBe(401);
  });
});
