import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { activity, area, db, exam, hobby, hobbySession, profile, user } from "@/db";
import { startActivity } from "@/lib/areas-db";
import { monday, parseStages } from "@/lib/hobby";
import { closeStage, createHobby, finishHobbySession, loadHobbies, ownHobbySession, saveStages, setHobbyRunning, startHobby } from "@/lib/hobby-db";
import { runTick } from "@/lib/notify/tick";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const week = monday(today);
const ago = (min: number) => new Date(Date.now() - min * 60_000);

async function person(id = "a") {
  await db.insert(user).values({ id, name: "", email: `${id}@example.com` });
  await db.insert(profile).values({ userId: id, mainTime: "15:00", weekly: Array(7).fill(0), openFrom: today, study: false });
}
const add = (over = {}) => createHobby("a", today, { name: "Chitarra", goal: null, deadline: null, weekly: 180, ...over });

beforeEach(async () => {
  await db.delete(user);
  await person();
});

it("conta le ore della settimana e chiude quelle passate una volta sola", async () => {
  const id = await add();
  await db.update(hobby).set({ openFrom: addDays(week, -7), streak: 1, best: 1 });
  await db.insert(hobbySession).values({ userId: "a", hobbyId: id, day: addDays(week, -1), seconds: 3 * 3600, status: "fatto" });
  await Promise.all([loadHobbies("a", today), loadHobbies("a", today)]);
  await db.insert(hobbySession).values({ userId: "a", hobbyId: id, day: today, seconds: 3600, status: "fatto" });
  expect(await loadHobbies("a", today)).toMatchObject([{ streak: 2, best: 2, openFrom: week, target: 180, done: 60, missing: 120 }]);
  expect(await loadHobbies("a", addDays(week, 7))).toMatchObject([{ streak: 0, best: 2, done: 0 }]);
});

it("al massimo tre cose attive, anche creandole insieme", async () => {
  await db.insert(area).values({ userId: "a", kind: "palestra", days: [0], time: "18:00", minutes: 60, openFrom: today });
  await db.insert(exam).values({ userId: "a", name: "Algoritmi", date: addDays(today, 40) });
  const results = await Promise.allSettled([add(), add({ name: "Disegno" })]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await db.delete(exam);
  await add({ name: "Disegno" });
});

it("un timer alla volta tra hobby e palestra", async () => {
  await db.insert(area).values({ userId: "a", kind: "palestra", days: [0, 1, 2, 3, 4, 5, 6], time: "18:00", minutes: 60, openFrom: today });
  const [one, two] = [await add(), await add({ name: "Disegno" })];
  const s1 = await startHobby("a", one, today);
  await db.update(hobbySession).set({ runningSince: ago(30) });
  await startHobby("a", two, today);
  const { session } = await ownHobbySession("a", s1);
  expect(session.runningSince).toBeNull();
  expect(session.seconds).toBeGreaterThanOrEqual(1800);
  await startActivity("a", "palestra", today);
  expect((await db.select().from(hobbySession)).every((s) => !s.runningSince)).toBe(true);
  await setHobbyRunning("a", s1, true);
  expect((await db.select().from(activity))[0]!.runningSince).toBeNull();
  expect(await startHobby("a", one, today)).toBe(s1);
  expect(await startHobby("a", one, addDays(today, 1))).not.toBe(s1);
  expect((await ownHobbySession("a", s1)).session.status).toBe("fatto");
});

it("le tappe si chiudono in ordine, con del lavoro vero, fino al traguardo", async () => {
  const id = await add({ goal: "Suonare Wonderwall" });
  await expect(startHobby("a", id, today)).rejects.toThrow("Prima dividi");
  await saveStages("a", id, parseStages("Accordi, 4 h\nStrofa, 2 h").stages);
  await expect(closeStage("a", id, "Accordi", today)).rejects.toThrow("almeno 10 minuti");
  const s = await startHobby("a", id, today);
  await db.update(hobbySession).set({ runningSince: ago(15) });
  await finishHobbySession("a", s);
  await Promise.all([closeStage("a", id, "Accordi", today), closeStage("a", id, "Accordi", today)]);
  expect(await loadHobbies("a", today)).toMatchObject([{ finishedOn: null, stage: { title: "Strofa" } }]);
  await expect(saveStages("a", id, parseStages("accordi").stages)).rejects.toThrow("già chiusa");
  await startHobby("a", id, today);
  await db.update(hobbySession).set({ runningSince: ago(15) }).where(eq(hobbySession.stage, "Strofa"));
  await closeStage("a", id, "Strofa", today);
  expect(await loadHobbies("a", today)).toMatchObject([{ finishedOn: today, missing: 0, open: null }]);
  await expect(startHobby("a", id, today)).rejects.toThrow("già raggiunto");
});

it("nessuno tocca gli hobby degli altri", async () => {
  const id = await add({ goal: "x" });
  await person("b");
  await expect(startHobby("b", id, today)).rejects.toThrow("non trovato");
  await expect(saveStages("b", id, [])).rejects.toThrow("non trovato");
  await expect(closeStage("b", id, "x", today)).rejects.toThrow("non trovato");
  expect(await loadHobbies("b", today)).toEqual([]);
});

it("il venerdì ricorda le ore che mancano, una volta sola", async () => {
  await add();
  await add({ name: "Disegno", weekly: 60 });
  await db.update(hobby).set({ openFrom: week });
  const friday = addDays(week, 11);
  const at = [16, 17].map((h) => new Date(`${friday}T${h}:30:00Z`)).find((d) => localNow(d, "Europe/Rome").minutes === 18 * 60 + 30)!;
  const sent: string[] = [];
  const send = async (_: unknown, r: { body: string }) => void sent.push(r.body);
  await runTick(at, send);
  await runTick(at, send);
  expect(sent).toEqual(["Chitarra, 3 h; Disegno, 1 h."]);
});
