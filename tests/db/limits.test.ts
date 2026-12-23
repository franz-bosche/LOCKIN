import { count, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, exam, material, profile, user } from "@/db";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const weekly = Array(7).fill(120);
let current = "";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/user", () => {
  const found = async () => ({ user: { id: current }, profile: { study: true, weekly }, today, minutes: 540 });
  return { requireUser: vi.fn(), requireMember: found, findMember: found, getUser: async () => ({ id: current }) };
});

import { createExam } from "@/app/actions";
import { POST } from "@/app/api/materiali/route";

const date = addDays(today, 20);

async function person(id: string, exams: number) {
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly, openFrom: today });
  return exams ? db.insert(exam).values(Array.from({ length: exams }, (_, i) => ({ userId: id, name: `E${i}`, date }))).returning() : [];
}

const upload = (examId: string, pages: string[]) =>
  POST(new Request("http://localhost/api/materiali", { method: "POST", body: JSON.stringify({ examId, name: "Dispensa", kind: "testo", pages }) }));

beforeEach(async () => {
  await db.delete(user);
});

describe("limiti per persona", () => {
  it("si ferma a 30 esami, senza contare quelli degli altri", async () => {
    await person("pieno", 30);
    await person("nuovo", 0);

    current = "pieno";
    expect((await createExam({ name: "Uno di troppo", date })).error).toContain("30 esami");
    current = "nuovo";
    expect(await createExam({ name: "Analisi", date })).toBeUndefined();

    const [n] = await db.select({ n: count() }).from(exam).where(eq(exam.userId, "pieno"));
    expect(n!.n).toBe(30);
  });

  it("limita i materiali sommando tutti gli esami della persona", async () => {
    const [a, b, c] = await person("pieno", 3);
    const [other] = await person("nuovo", 1);
    const big = Array(85).fill("a".repeat(100_000));
    await db.insert(material).values([a!, b!].map((e) => ({ userId: "pieno", examId: e.id, name: "Libro", kind: "testo" as const, pages: big })));
    const pages = Array(30).fill("b".repeat(99_000));

    current = "pieno";
    expect((await upload(c!.id, pages)).status).toBe(200);
    const refused = await upload(c!.id, pages);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain("finito lo spazio");
    current = "nuovo";
    expect((await upload(other!.id, pages)).status).toBe(200);
  });
});
