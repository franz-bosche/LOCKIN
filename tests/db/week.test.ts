import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { activity, area, db, dayLog, exam, hobby, hobbySession, hobbyWeek, profile, user } from "@/db";
import { monday } from "@/lib/hobby";
import { loadHobbies } from "@/lib/hobby-db";
import { runTick } from "@/lib/notify/tick";
import { addDays, localNow } from "@/lib/time";
import { hasWeek, verdict } from "@/lib/week";
import { loadWeeks } from "@/lib/week-db";

const tz = "Europe/Rome";
const { day: today } = localNow(new Date(), tz);
const next = addDays(monday(today), 7);
const d = (n: number) => addDays(next, n - 7); // 0 = lunedì della settimana che si chiude

beforeEach(async () => {
  await db.delete(user);
  for (const id of ["a", "b"]) {
    await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
    await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(60), openFrom: next });
  }
  await db.insert(exam).values({ userId: "a", name: "Algoritmi", date: addDays(next, 60) });
  await db.insert(dayLog).values([
    ...[0, 1, 2, 3].map((n) => ({ userId: "a", day: d(n), outcome: "tenuto" as const, streakBefore: 0, open: 0 })),
    { userId: "a", day: d(4), outcome: "saltato", streakBefore: 4, open: 1, reason: "tempo" },
    { userId: "a", day: d(5), outcome: "pausa", streakBefore: 0, open: 0 },
  ]);
  await db.insert(area).values({ userId: "a", kind: "palestra", days: [0, 2], time: "18:00", minutes: 60, openFrom: next });
  await db.insert(activity).values([
    { userId: "a", kind: "palestra", day: d(0), minutes: 60, status: "fatto", seconds: 3000 },
    { userId: "a", kind: "palestra", day: d(2), minutes: 60, status: "saltato" },
  ]);
  const [h] = await db.insert(hobby).values({ userId: "a", name: "Chitarra", weekly: 180, openFrom: d(0) }).returning();
  await db.insert(hobbySession).values({ userId: "a", hobbyId: h!.id, day: d(6), seconds: 3600, status: "fatto" });
});

it("mette insieme studio, palestra e hobby della settimana chiusa", async () => {
  const { areas, reason, examAhead, week } = await loadWeeks("a", next, tz);
  expect(week).toBe(d(0));
  expect(areas.map((a) => [a.kind, a.weeks.at(-1)])).toEqual([
    ["studio", { week, kept: 4, due: 5, minutes: 0 }],
    ["palestra", { week, kept: 1, due: 2, minutes: 50 }],
    ["hobby", { week, kept: 60, due: 180, minutes: 60 }],
  ]);
  expect(areas[1]!.skips).toEqual([0, 0, 1, 0, 0, 0, 0]);
  expect([reason, examAhead]).toEqual(["tempo", true]);
  expect(hasWeek((await loadWeeks("b", next, tz)).areas)).toBe(false);
});

it("cambiare le ore dopo non riscrive la settimana passata", async () => {
  await Promise.all([loadHobbies("a", next), loadHobbies("a", next)]);
  await db.update(hobby).set({ weekly: 30 }).where(eq(hobby.userId, "a"));
  expect(await db.select().from(hobbyWeek)).toMatchObject([{ week: d(0), target: 180, minutes: 60 }]);
  expect((await loadWeeks("a", next, tz)).areas[2]!.weeks.at(-1)).toMatchObject({ due: 180 });
});

it("un traguardo raggiunto resta nel riepilogo di quella settimana e poi esce", async () => {
  await db.update(hobby).set({ finishedOn: d(3), goal: "x" });
  expect((await loadWeeks("a", next, tz)).areas[2]).toMatchObject({ reached: true });
  expect((await loadWeeks("a", addDays(next, 7), tz)).areas.map((a) => a.kind)).toEqual(["studio", "palestra"]);
});

it("il lunedì mattina arriva un solo riepilogo, e solo a chi ne ha uno", async () => {
  const at = [8, 9].map((h) => new Date(`${next}T0${h}:30:00Z`)).find((x) => localNow(x, tz).minutes === 10 * 60 + 30)!;
  const sent: [string, string][] = [];
  const send = async (row: { email: string }, r: { key: string; body: string }) => void (r.key.startsWith("settimana") && sent.push([row.email, r.body]));
  for (let i = 0; i < 3; i++) await runTick(at, send);
  expect(sent).toEqual([["a@example.com", verdict((await loadWeeks("a", next, tz)).areas)]]);
});
