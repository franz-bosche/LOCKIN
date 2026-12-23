import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { activity, area, db, profile, user } from "@/db";
import { finishActivity, loadArea, ownActivity, setActivityRunning, startActivity } from "@/lib/areas-db";
import { addDays, localNow, weekday } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const ALL = [0, 1, 2, 3, 4, 5, 6];
const hourAgo = () => new Date(Date.now() - 3600_000);

async function gym(values: Partial<typeof area.$inferInsert> = {}, id = "a") {
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(0), openFrom: today, study: false });
  await db.insert(area).values({ userId: id, kind: "palestra", days: ALL, time: "18:00", minutes: 60, openFrom: today, ...values });
}

beforeEach(async () => {
  await db.delete(user);
});

it("si chiude solo dopo il minimo di tempo e conta il giorno dopo", async () => {
  await gym();
  const id = await startActivity("a", "palestra", today);
  expect(await startActivity("a", "palestra", today)).toBe(id);
  await expect(finishActivity("a", id)).rejects.toThrow("troppo presto");
  await db.update(activity).set({ runningSince: hourAgo() });
  await finishActivity("a", id);
  expect(await loadArea("a", "palestra", today)).toMatchObject({ streak: 0, activity: { status: "fatto" } });
  expect(await loadArea("a", "palestra", addDays(today, 1))).toMatchObject({ streak: 1, best: 1 });
});

it("due aperture insieme non chiudono due volte lo stesso giorno", async () => {
  await gym({ openFrom: addDays(today, -1), streak: 2 });
  await db.insert(activity).values({ userId: "a", kind: "palestra", day: addDays(today, -1), minutes: 60, status: "fatto" });
  await Promise.all([loadArea("a", "palestra", today), loadArea("a", "palestra", today), loadArea("a", "palestra", today)]);
  expect((await loadArea("a", "palestra", today))!.streak).toBe(3);
});

it("chi finisce dopo mezzanotte non perde la serie, chi lo dimentica aperto sì", async () => {
  await gym({ openFrom: addDays(today, -1), streak: 2 });
  const values = { userId: "a", kind: "palestra" as const, day: addDays(today, -1), minutes: 60 };
  const [row] = await db.insert(activity).values({ ...values, startedAt: hourAgo(), runningSince: hourAgo() }).returning();
  expect(await loadArea("a", "palestra", today)).toMatchObject({ streak: 2, late: { id: row!.id } });
  await finishActivity("a", row!.id);
  expect(await loadArea("a", "palestra", today)).toMatchObject({ streak: 3, late: null });

  await db.delete(activity);
  await db.update(area).set({ openFrom: addDays(today, -1) });
  const [old] = await db.insert(activity).values({ ...values, startedAt: new Date(Date.now() - 20 * 3600_000), runningSince: hourAgo() }).returning();
  expect((await loadArea("a", "palestra", today))!.streak).toBe(0);
  await expect(finishActivity("a", old!.id)).rejects.toThrow("già chiuso");
});

it("nei giorni di riposo non parte, e nessuno tocca gli allenamenti altrui", async () => {
  await gym({ days: ALL.filter((d) => d !== weekday(today)) });
  await expect(startActivity("a", "palestra", today)).rejects.toThrow("riposo");
  await db.update(area).set({ days: ALL }).where(eq(area.userId, "a"));
  const id = await startActivity("a", "palestra", today);
  await gym({}, "b");
  await expect(ownActivity("b", id)).rejects.toThrow("non trovato");
  await expect(setActivityRunning("b", id, false)).rejects.toThrow("non trovato");
  await expect(finishActivity("b", id)).rejects.toThrow("non trovato");
});

it("nato a orario passato non è un salto, ma se lo fai conta", async () => {
  await gym({ openFrom: addDays(today, 1) });
  expect((await loadArea("a", "palestra", today))!.state).toBe("facoltativo");
  const id = await startActivity("a", "palestra", today);
  await db.update(activity).set({ runningSince: hourAgo() });
  await finishActivity("a", id);
  expect((await loadArea("a", "palestra", addDays(today, 1)))!.streak).toBe(1);
});
