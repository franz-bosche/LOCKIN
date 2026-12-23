import { addDays, type Day } from "./time";

/** Valore di `carried` per un impegno spostato a oggi in anticipo per scelta dello studente. */
export const EARLY_CARRIED = -1;
export const isEarly = (t: { carried: number }) => t.carried === EARLY_CARRIED;

export type OpenTask = {
  id: string;
  day: Day;
  status: "da_fare" | "sospeso" | "fatto" | "perso";
  /** Ultimo giorno in cui la verifica si è bloccata per colpa dell'AI. */
  suspendedOn: Day | null;
  carried: number;
  examDate: Day;
};
export type Outcome = "tenuto" | "saltato" | "pausa" | "vuoto";
export type DayResult = { day: Day; outcome: Outcome; streakBefore: number; open: number };

export type CloseInput = {
  /** Primo giorno non ancora chiuso. */
  from: Day;
  today: Day;
  tasks: OpenTask[];
  pauses: { from: Day; to: Day }[];
  streak: number;
  best: number;
};

/** Chiude tutti i giorni finiti: aggiorna la serie e sposta avanti ciò che non è stato verificato. */
export function closeDays(input: CloseInput) {
  const tasks = input.tasks.map((t) => ({ ...t }));
  const results: DayResult[] = [];
  let { streak, best } = input;

  for (let day = input.from; day < input.today; day = addDays(day, 1)) {
    const next = addDays(day, 1);
    const open = tasks.filter((t) => (t.status === "da_fare" || t.status === "sospeso") && t.day <= day);
    const done = tasks.some((t) => t.status === "fatto" && t.day === day);
    const paused = input.pauses.some((p) => p.from <= day && day <= p.to);
    const due = open.filter((t) => !isEarly(t));
    const missed = paused ? [] : due.filter((t) => !(t.status === "sospeso" && t.suspendedOn === day));

    const streakBefore = streak;
    let outcome: Outcome;
    if (paused) outcome = "pausa";
    else if (missed.length) {
      outcome = "saltato";
      streak = 0;
    } else if (due.length || done) {
      outcome = "tenuto";
      streak++;
      best = Math.max(best, streak);
    } else outcome = "vuoto";
    results.push({ day, outcome, streakBefore, open: missed.length });

    for (const t of missed) t.carried++;
    for (const t of open) {
      if (isEarly(t)) t.carried = 0;
      t.day = next;
      if (next >= t.examDate) t.status = "perso";
    }
  }

  const before = new Map(input.tasks.map((t) => [t.id, t]));
  const changed = tasks.filter((t) => {
    const b = before.get(t.id)!;
    return b.day !== t.day || b.status !== t.status || b.carried !== t.carried;
  });
  return { results, changed, streak, best };
}

/** Prima i recuperi, poi l'esame più vicino, poi l'ordine del piano. La prima è la sessione principale. */
export function sortTasks<T extends { carried: number; examDate: Day; sort: number }>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      Number(b.carried > 0) - Number(a.carried > 0) ||
      a.examDate.localeCompare(b.examDate) ||
      a.sort - b.sort,
  );
}

/** Secondi di timer richiesti prima di poter chiedere la verifica. */
export function requiredSeconds(minutes: number, retry: boolean) {
  const full = minutes * 60 * 0.6;
  return Math.round(retry ? Math.min(full, 10 * 60) : full);
}

export const QUESTIONS_PER_CHECK = 3;
export const PASS_MARK = 2;
