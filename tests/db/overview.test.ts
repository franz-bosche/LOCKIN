import { beforeEach, expect, it, vi } from "vitest";
import { aiConnection, aiUsage, db, exam, notification, profile, studySession, task, topic, user } from "@/db";
import { github, siteNumbers } from "@/lib/overview";
import { addDays, localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

beforeEach(async () => {
  await db.delete(user);
});

it("conta persone, passi e attività senza far uscire dati personali", async () => {
  await db.insert(user).values([
    { id: "a", name: "Anna", email: "anna@example.com" },
    { id: "b", name: "Bea", email: "bea@example.com", createdAt: ago(10) },
    { id: "c", name: "Ciro", email: "ciro@example.com", createdAt: ago(90) },
  ]);
  await db.insert(profile).values([
    { userId: "a", mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today },
    { userId: "b", mainTime: "15:00", weekly: Array(7).fill(120), openFrom: addDays(today, -3) },
  ]);
  await db.insert(aiConnection).values({ userId: "a", provider: "google", sealedKey: "x", keyHint: "1234", model: "m" });
  await db.insert(aiConnection).values({ userId: "b", provider: "google", sealedKey: "segreta", keyHint: "9876", model: "m" });
  await db.insert(aiUsage).values([
    { userId: "a", day: today, requests: 4 },
    { userId: "b", day: addDays(today, -3), requests: 6 },
  ]);
  const [e] = await db.insert(exam).values({ userId: "a", name: "Analisi", date: addDays(today, 9) }).returning();
  const [t] = await db.insert(topic).values({ userId: "a", examId: e!.id, position: 0, title: "Limiti", minutes: 30, source: { materialId: "m", from: 1, to: 1 } }).returning();
  const [k] = await db.insert(task).values({ userId: "a", examId: e!.id, topicId: t!.id, kind: "studio", day: today, minutes: 30, sort: 0, status: "sospeso" }).returning();
  await db.insert(studySession).values([
    { userId: "a", taskId: k!.id, status: "superata", startedAt: new Date(), endedAt: new Date() },
    { userId: "a", taskId: k!.id, status: "superata", startedAt: ago(3), endedAt: ago(3) },
    { userId: "a", taskId: k!.id, status: "rifare", startedAt: ago(20), endedAt: ago(20) },
  ]);
  await db.insert(notification).values({ userId: "a", key: "k" });

  const n = await siteNumbers();
  expect(n.steps).toEqual({ iscritti: 3, profilo: 2, ai: 2, esame: 1, piano: 1, superata: 1 });
  expect(n.signups).toEqual({ oggi: 1, settimana: 1, mese: 2 });
  expect(n.active).toEqual({ oggi: 1, settimana: 1, mese: 1 });
  expect(n.passed).toEqual({ oggi: 1, settimana: 2, mese: 2 });
  expect(n.failed).toEqual({ oggi: 0, settimana: 0, mese: 1 });
  expect(n.reminders.oggi).toBe(1);
  expect(n.requests).toEqual({ oggi: 4, settimana: 10, mese: 10 });
  expect(n.providers).toEqual({ google: 2 });
  expect(n).toMatchObject({ suspended: 1, push: 0, behind: 1 });
  expect(n.bytes).toBeGreaterThan(0);
  expect(JSON.stringify(n)).not.toMatch(/Anna|example\.com|Analisi|segreta|9876/);
});

it("legge lo stato da GitHub e regge se non risponde", async () => {
  const run = (name: string, head_sha: string, conclusion: string | null) => ({ name, head_sha, status: conclusion ? "completed" : "in_progress", conclusion, html_url: "u" });
  const answers: Record<string, unknown> = {
    pulls: [{ number: 11, title: "Prova", html_url: "u", head: { sha: "p" } }],
    main: { workflow_runs: [run("Sito vero", "m", null), run("Test", "m", "success"), run("Test", "vecchio", "failure")] },
    pr: { workflow_runs: [run("Test", "p", "failure")] },
  };
  const get = async (url: unknown) => Response.json(answers[String(url).includes("/pulls") ? "pulls" : String(url).includes("branch=main") ? "main" : "pr"]);
  expect(await github(get as typeof fetch)).toMatchObject({ site: { state: "in corso" }, tests: { state: "ok" }, pulls: [{ number: 11, state: "rotto" }] });

  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await github((async () => new Response("", { status: 403 })) as typeof fetch)).toBeNull();
});
