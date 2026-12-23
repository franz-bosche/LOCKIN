import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { activity, area, db, exam, notification, profile, user } from "@/db";
import { addSet, finishActivity, loadArea, ownActivity, pastWorkouts, removeSet, setActivityRunning, startActivity } from "@/lib/areas-db";
import { runTick } from "@/lib/notify/tick";
import { parseSheet } from "@/lib/gym";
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

it("con la scheda: serie segnate una volta sola, chiusura solo se bastano, poi tocca all'allenamento dopo", async () => {
  await gym({ sheet: parseSheet("A\nPanca 2x8\nB\nSquat 3x5").workouts });
  const id = await startActivity("a", "palestra", today);
  await db.update(activity).set({ runningSince: hourAgo() });
  await expect(finishActivity("a", id)).rejects.toThrow("Mancano 2 serie");
  const set = { kg: 60, reps: 8 };
  await Promise.all([addSet("a", id, 0, 0, set), addSet("a", id, 0, 0, set)]);
  expect((await ownActivity("a", id)).log![0]!.done).toEqual([set]);
  await addSet("a", id, 0, 1, set);
  await removeSet("a", id, 0, 2);
  await expect(finishActivity("a", id)).rejects.toThrow("Manca una serie");
  await addSet("a", id, 0, 1, { kg: 62.5, reps: 6 });
  await expect(addSet("b", id, 0, 2, set)).rejects.toThrow("non trovato");
  await expect(addSet("a", id, 5, 0, set)).rejects.toThrow("Esercizio non trovato");
  await finishActivity("a", id);
  await expect(addSet("a", id, 0, 2, set)).rejects.toThrow("già chiuso");
  expect(await pastWorkouts("a", "palestra")).toMatchObject([{ day: today, log: [{ name: "Panca", done: [set, { kg: 62.5, reps: 6 }] }] }]);
  expect((await loadArea("a", "palestra", today))!.next!.name).toBe("B");
});

it("sotto esame l'allenamento è più corto, e il giorno dell'esame non è un salto", async () => {
  await gym({ sheet: parseSheet("Panca 5x8").workouts, streak: 4, best: 4 });
  const [e] = await db.insert(exam).values({ userId: "a", name: "Algoritmi", date: addDays(today, 15) }).returning();
  expect(await loadArea("a", "palestra", today)).toMatchObject({ near: null, todayMinutes: 60, state: "previsto" });
  await db.update(exam).set({ date: addDays(today, 14) }).where(eq(exam.id, e!.id));
  expect(await loadArea("a", "palestra", today)).toMatchObject({ near: { name: "Algoritmi", daysLeft: 14 }, todayMinutes: 35, minutes: 60 });
  const id = await startActivity("a", "palestra", today);
  expect(await ownActivity("a", id)).toMatchObject({ minutes: 35, log: [{ sets: 3 }] });

  await db.delete(activity);
  await db.update(exam).set({ date: today });
  expect((await loadArea("a", "palestra", today))!.state).toBe("esame");
  expect(await loadArea("a", "palestra", addDays(today, 1))).toMatchObject({ streak: 4, recoverOn: null });
});

it("il controllo periodico manda gli avvisi della palestra una volta sola, uno per giro", async () => {
  await gym({ openFrom: addDays(today, -1), days: [weekday(addDays(today, -1))], streak: 2 });
  await db.delete(notification);
  const sent: string[] = [];
  const send = async (_: unknown, r: { key: string }) => void sent.push(r.key.split(":")[0]!);
  const hour = (h: number, m = 0) => Array.from({ length: 4 }, (_, i) => new Date(`${today}T${String(h - i).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`)).find((d) => localNow(d, "Europe/Rome").minutes === h * 60 + m)!;
  await Promise.all([runTick(hour(9), send), runTick(hour(9), send)]);
  await runTick(hour(9, 15), send);
  expect(sent).toEqual(["palestra-salto"]);
  // Oggi è il primo giorno libero: tocca al recupero.
  await runTick(hour(17, 30), send);
  await runTick(hour(18, 30), send);
  await runTick(hour(21), send);
  expect(sent).toEqual(["palestra-salto", "palestra-prima", "palestra-ritardo", "sera"]);
});
