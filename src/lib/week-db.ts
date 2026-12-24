import "server-only";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { activity, db, dayLog, exam, hobbySession, hobbyWeek, studySession } from "@/db";
import { loadArea } from "./areas-db";
import { monday } from "./hobby";
import { loadHobbies } from "./hobby-db";
import { elapsedSeconds } from "./study";
import { addDays, localNow, weekday, type Day } from "./time";
import type { AreaReport, SkipReason } from "./week";

const WEEKS = 4;

/** Come sono andate le ultime settimane finite, ambito per ambito. I giorni passati vanno chiusi prima (lo fa requireMember). */
export async function loadWeeks(userId: string, today: Day, timeZone: string) {
  const current = monday(today);
  const from = addDays(current, -7 * WEEKS);
  // Aprire palestra e hobby chiude quello che è rimasto indietro.
  const [gym, hobbies] = await Promise.all([loadArea(userId, "palestra", today), loadHobbies(userId, today)]);
  const [logs, studied, trained, played, hobbyWeeks, exams] = await Promise.all([
    db.select({ day: dayLog.day, outcome: dayLog.outcome, reason: dayLog.reason }).from(dayLog).where(and(eq(dayLog.userId, userId), gte(dayLog.day, from), lt(dayLog.day, current))),
    // Un giorno di margine: il fuso dell'utente può essere avanti rispetto a UTC.
    db.select().from(studySession).where(and(eq(studySession.userId, userId), gte(studySession.startedAt, new Date(`${addDays(from, -1)}T00:00:00Z`)))),
    db.select().from(activity).where(and(eq(activity.userId, userId), eq(activity.kind, "palestra"), gte(activity.day, from))),
    db.select().from(hobbySession).where(and(eq(hobbySession.userId, userId), gte(hobbySession.day, from))),
    hobbies.length ? db.select().from(hobbyWeek).where(and(inArray(hobbyWeek.hobbyId, hobbies.map((h) => h.id)), gte(hobbyWeek.week, from))) : [],
    db.select({ id: exam.id }).from(exam).where(and(eq(exam.userId, userId), gte(exam.date, today))).limit(1),
  ]);

  const starts = Array.from({ length: WEEKS }, (_, i) => addDays(from, 7 * i));
  const minutesIn = (rows: { day: Day; seconds: number }[], week: Day) => Math.round(rows.filter((r) => monday(r.day) === week).reduce((n, r) => n + r.seconds, 0) / 60);
  const study = studied.map((s) => ({ day: localNow(s.startedAt, timeZone).day, seconds: elapsedSeconds(s) }));
  const gymTime = trained.map((s) => ({ day: s.day, seconds: elapsedSeconds(s) }));

  const areas: AreaReport[] = [];
  const studyWeeks = starts.map((week) => {
    const days = logs.filter((l) => monday(l.day) === week);
    const kept = days.filter((l) => l.outcome === "tenuto").length;
    return { week, kept, due: kept + days.filter((l) => l.outcome === "saltato").length, minutes: minutesIn(study, week) };
  });
  const studyNow = minutesIn(study, current);
  if (exams.length || studyNow || studyWeeks.some((w) => w.due || w.minutes)) areas.push({ kind: "studio", id: "studio", name: "Studio", href: "/progressi", weeks: studyWeeks, now: studyNow });

  if (gym) {
    const skips = Array<number>(7).fill(0);
    for (const t of trained) if (t.status === "saltato" && t.day < current) skips[weekday(t.day)]!++;
    areas.push({
      kind: "palestra",
      id: "palestra",
      name: "Palestra",
      href: "/palestra",
      weeks: starts.map((week) => {
        const mine = trained.filter((t) => monday(t.day) === week);
        const kept = mine.filter((t) => t.status === "fatto").length;
        return { week, kept, due: kept + mine.filter((t) => t.status === "saltato").length, minutes: minutesIn(gymTime, week) };
      }),
      now: minutesIn(gymTime, current),
      days: gym.days,
      skips,
    });
  }

  const lastWeek = addDays(current, -7);
  for (const h of hobbies) {
    if (h.finishedOn && h.finishedOn < lastWeek) continue;
    const mine = played.filter((s) => s.hobbyId === h.id).map((s) => ({ day: s.day, seconds: elapsedSeconds(s) }));
    areas.push({
      kind: "hobby",
      id: h.id,
      name: h.name,
      href: `/hobby/${h.id}`,
      weeks: starts.map((week) => {
        const closed = hobbyWeeks.find((w) => w.hobbyId === h.id && w.week === week);
        const minutes = closed?.minutes ?? minutesIn(mine, week);
        return { week, kept: Math.min(minutes, closed?.target ?? 0), due: closed?.target ?? 0, minutes };
      }),
      now: minutesIn(mine, current),
      weekly: h.weekly,
      reached: Boolean(h.finishedOn && h.finishedOn < current),
    });
  }

  const reasons = logs.flatMap((l) => (l.reason && l.day >= addDays(current, -14) ? [l.reason] : []));
  const reason = [...new Set(reasons)].sort((a, b) => reasons.filter((r) => r === b).length - reasons.filter((r) => r === a).length)[0] ?? null;
  return { week: lastWeek, current, areas, examAhead: exams.length > 0, reason: reason as SkipReason | null };
}
