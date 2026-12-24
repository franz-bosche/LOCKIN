import "server-only";
import { and, eq, gt, gte, lte } from "drizzle-orm";
import { activity, db, dayLog, exam, notification, pause, profile, studySession, user } from "@/db";
import { loadArea } from "../areas-db";
import { closeUserDays } from "../days";
import { baseUrl, emailEnabled } from "../env";
import { loadHobbies } from "../hobby-db";
import { isEarly } from "../streak";
import { tasksForToday } from "../study";
import { addDays, localNow, weekday } from "../time";
import { hasWeek, verdict } from "../week";
import { loadWeeks } from "../week-db";
import { reminderFooter, sendMail } from "./email";
import { pushTo } from "./push";
import { RECAP_FROM, RECAP_TO, remindersFor, reminderSubject, type Reminder } from "./reminders";

type Row = { profile: typeof profile.$inferSelect; email: string };
export type Deliver = (row: Row, reminder: Reminder, day: string) => Promise<void>;

const deliver: Deliver = async (row, r, day) => {
  await pushTo(row.profile.userId, r);
  if (r.email && row.profile.emailReminders && emailEnabled) {
    await sendMail({
      to: row.email,
      subject: reminderSubject(r, day),
      text: r.body,
      action: { label: "Apri Lock In", url: `${baseUrl()}${r.url}` },
      footer: reminderFooter(),
    });
  }
};

async function remind(row: Row, now: Date, send: Deliver) {
  const { userId, timeZone } = row.profile;
  const { day, minutes } = localNow(now, timeZone);
  const p = row.profile.openFrom < day ? ((await closeUserDays(userId, day)) ?? row.profile) : row.profile;

  const [tasks, pauses, sessions, yesterday, exams, gym, hobbies, [gymYesterday]] = await Promise.all([
    tasksForToday(userId, day),
    db.select({ id: pause.id }).from(pause).where(and(eq(pause.userId, userId), lte(pause.from, day), gte(pause.to, day))),
    db
      .select({ at: studySession.startedAt })
      .from(studySession)
      .where(and(eq(studySession.userId, userId), gte(studySession.startedAt, new Date(now.getTime() - 25 * 3600_000)))),
    db.select({ outcome: dayLog.outcome }).from(dayLog).where(and(eq(dayLog.userId, userId), eq(dayLog.day, addDays(day, -1)))),
    db.select({ name: exam.name }).from(exam).where(and(eq(exam.userId, userId), eq(exam.date, day))),
    loadArea(userId, "palestra", day, now),
    loadHobbies(userId, day),
    db
      .select({ status: activity.status })
      .from(activity)
      .where(and(eq(activity.userId, userId), eq(activity.kind, "palestra"), eq(activity.day, addDays(day, -1)))),
  ]);

  const gymDue = gym && (gym.state === "previsto" || gym.state === "recupero") && gym.activity?.status !== "fatto";
  // Serve solo il lunedì mattina: negli altri giri si evita il lavoro.
  const recapTime = weekday(day) === 0 && minutes >= RECAP_FROM && minutes < RECAP_TO;
  const week = recapTime ? await loadWeeks(userId, day, timeZone) : null;
  const reminders = remindersFor({
    day,
    minutes,
    mainTime: p.mainTime,
    paused: pauses.length > 0,
    open: tasks.filter((t) => t.status !== "fatto" && !isEarly(t)),
    startedToday: sessions.some((s) => localNow(s.at, timeZone).day === day),
    skippedYesterday: yesterday[0]?.outcome === "saltato",
    examToday: exams[0]?.name ?? null,
    gym: gymDue ? { title: gym.activity?.workout ?? gym.next?.name ?? "Allenamento", time: gym.time, started: Boolean(gym.activity) } : null,
    gymSkipped: gym && gymYesterday?.status === "saltato" ? { recoverOn: gym.recoverOn } : null,
    hobbies: hobbies.filter((h) => h.missing > 0),
    recap: week && hasWeek(week.areas) ? verdict(week.areas) : null,
  });
  // Uno per volta: se il primo è già partito in un giro precedente, si passa al successivo.
  for (const reminder of reminders) {
    // Prima si prenota, poi si invia: meglio un avviso perso che lo stesso avviso due volte.
    const [reserved] = await db.insert(notification).values({ userId, key: reminder.key }).onConflictDoNothing().returning({ id: notification.id });
    if (!reserved) continue;
    await send(row, reminder, day);
    return true;
  }
  return false;
}

const BATCH = 20;

export async function runTick(now = new Date(), send: Deliver = deliver) {
  let sent = 0;
  let failed = 0;
  let after = "";
  for (;;) {
    const rows = await db
      .select({ profile, email: user.email })
      .from(profile)
      .innerJoin(user, eq(user.id, profile.userId))
      .where(gt(profile.userId, after))
      .orderBy(profile.userId)
      .limit(BATCH);
    if (!rows.length) break;
    const results = await Promise.allSettled(rows.map((r) => remind(r, now, send)));
    for (const r of results) {
      if (r.status === "rejected") {
        failed++;
        console.error("promemoria fallito", r.reason instanceof Error ? r.reason.message : "errore");
      } else if (r.value) sent++;
    }
    after = rows.at(-1)!.profile.userId;
  }
  await db.delete(notification).where(lte(notification.sentAt, new Date(now.getTime() - 60 * 86_400_000)));
  return { sent, failed };
}
