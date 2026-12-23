import { addDays, localNow, weekday, type Day } from "./time";

export type CalendarState = "tenuto" | "saltato" | "pausa" | "vuoto" | "oggi" | "nessuno";
export type CalendarDay = { day: Day; state: CalendarState };
export type WeeklyStudy = { weekStart: Day; minutes: number };
export type ExamProgress = { id: string; name: string; date: Day; closedTopics: number; knownTopics: number; totalTopics: number };

export type TopicTaskLike = {
  kind: "studio" | "ripasso";
  status: "da_fare" | "sospeso" | "fatto" | "perso";
  share: number;
};

/**
 * Un argomento è chiuso con verifica solo se non è segnato "lo so già", non ha parti di studio aperte
 * e la somma delle quote completate è almeno 0.95 (coerente con replanIn). Un ripasso da solo non lo chiude.
 */
export function isTopicClosed(tasks: TopicTaskLike[], known = false): boolean {
  if (known) return false;
  const studio = tasks.filter((t) => t.kind === "studio");
  if (!studio.length) return false;
  if (studio.some((t) => t.status === "da_fare" || t.status === "sospeso")) return false;
  const doneShare = studio.filter((t) => t.status === "fatto").reduce((sum, t) => sum + t.share, 0);
  return doneShare >= 0.95;
}

/** Ultimi N giorni fino a oggi. I giorni senza riga in day_log (prima dell'iscrizione o oggi) non risultano mai saltati. */
export function buildCalendar(
  today: Day,
  logs: { day: Day; outcome: "tenuto" | "saltato" | "pausa" | "vuoto" }[],
  days = 60,
): CalendarDay[] {
  const byDay = new Map(logs.map((l) => [l.day, l.outcome]));
  const start = addDays(today, -(days - 1));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(start, i);
    if (day === today) return { day, state: "oggi" as const };
    const outcome = byDay.get(day);
    return { day, state: outcome ?? ("nessuno" as const) };
  });
}

/** Minuti studiati per settimana (lunedì-domenica) nel fuso orario dell'utente. */
export function buildWeeklyHours(
  sessions: { startedAt: Date; seconds: number }[],
  today: Day,
  timeZone: string,
  weeks = 8,
): WeeklyStudy[] {
  const currentMonday = addDays(today, -weekday(today));
  const starts = Array.from({ length: weeks }, (_, i) => addDays(currentMonday, -7 * (weeks - 1 - i)));
  const totals = new Map<Day, number>(starts.map((w) => [w, 0]));

  for (const s of sessions) {
    const localDay = localNow(s.startedAt, timeZone).day;
    const monday = addDays(localDay, -weekday(localDay));
    if (totals.has(monday)) totals.set(monday, totals.get(monday)! + Math.max(0, s.seconds));
  }

  return starts.map((weekStart) => ({
    weekStart,
    minutes: Math.round((totals.get(weekStart) ?? 0) / 60),
  }));
}

export function buildExamProgress(
  exams: { id: string; name: string; date: Day }[],
  topics: { id: string; examId: string; known?: boolean }[],
  tasks: (TopicTaskLike & { topicId: string })[],
): ExamProgress[] {
  const tasksByTopic = new Map<string, TopicTaskLike[]>();
  for (const t of tasks) {
    const list = tasksByTopic.get(t.topicId);
    if (list) list.push(t);
    else tasksByTopic.set(t.topicId, [t]);
  }

  return exams.map((e) => {
    const examTopics = topics.filter((tp) => tp.examId === e.id);
    return {
      id: e.id,
      name: e.name,
      date: e.date,
      closedTopics: examTopics.filter((tp) => isTopicClosed(tasksByTopic.get(tp.id) ?? [], Boolean(tp.known))).length,
      knownTopics: examTopics.filter((tp) => Boolean(tp.known)).length,
      totalTopics: examTopics.length,
    };
  });
}
