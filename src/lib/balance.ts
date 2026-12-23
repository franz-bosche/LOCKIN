import { addDays, weekday, type Day } from "./time";

/** `work` sono i minuti di studio che mancano, `review` quelli per ripassare tutto. */
export type ExamLoad = { id: string; date: Day; work: number; review: number };
export type DayShare = { /** L'esame a cui è riservata tutta la giornata, se c'è. */ focus: string | null; shares: Record<string, number> };

const MAX_FOCUS_DAYS = 3;
/** Fuori dai giorni riservati nessun esame resta a secco: gli spetta almeno questa parte, o questi minuti. */
const MIN_SHARE = 0.4;
const MIN_MINUTES = 30;

/**
 * Divide ogni giornata tra gli esami.
 * Gli ultimi giorni prima di un esame sono solo suoi. Prima, le ore si dividono in base a ciò che a ciascuno
 * manca ancora: chi avrà giorni tutti per sé dopo gli altri esami cede il posto a chi viene prima.
 */
export function balanceExams(exams: ExamLoad[], today: Day, weekly: number[]): Map<Day, DayShare> {
  const sorted = exams.filter((e) => e.date > today).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const need = new Map(sorted.map((e) => [e.id, e.work + e.review]));
  const hours = (day: Day) => weekly[weekday(day)] ?? 0;
  const result = new Map<Day, DayShare>();

  // Dall'ultimo intervallo al primo: così si sa già quanto ognuno potrà fare dopo.
  for (let i = sorted.length - 1; i >= 0; i--) {
    const active = sorted.slice(i);
    const nearest = active[0]!;
    const days: Day[] = [];
    for (let day = i ? sorted[i - 1]!.date : today; day < nearest.date; day = addDays(day, 1)) days.push(day);

    const alone = active.length === 1;
    const focus = new Set<Day>(alone ? days : []);
    if (!alone && active[1]!.date !== nearest.date) {
      let space = 0;
      for (const day of [...days].reverse()) {
        if (focus.size >= MAX_FOCUS_DAYS || (focus.size && space >= nearest.review)) break;
        if (!hours(day)) continue;
        focus.add(day);
        space += hours(day);
      }
    }

    const future = (list: Day[]) => list.filter((d) => d > today).reduce((n, d) => n + hours(d), 0);
    const use = (id: string, minutes: number) => need.set(id, Math.max(0, need.get(id)! - minutes));
    use(nearest.id, future([...focus]));

    const total = active.reduce((n, e) => n + need.get(e.id)!, 0);
    const wanted = new Map(active.map((e) => [e.id, total ? need.get(e.id)! / total : 1 / active.length]));
    for (const day of days) {
      if (focus.has(day)) {
        result.set(day, { focus: nearest.id, shares: { [nearest.id]: 1 } });
        continue;
      }
      const floor = Math.min(1 / active.length, Math.max(MIN_SHARE / active.length, hours(day) ? MIN_MINUTES / hours(day) : 0));
      const spare = 1 - floor * active.length;
      result.set(day, { focus: null, shares: Object.fromEntries(active.map((e) => [e.id, floor + spare * wanted.get(e.id)!])) });
    }
    const shared = future(days.filter((d) => !focus.has(d)));
    for (const e of active) use(e.id, shared * wanted.get(e.id)!);
  }
  return result;
}
