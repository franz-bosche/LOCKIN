import { addDays, weekday, type Day } from "./time";

export type AreaState = {
  /** Giorni fissi, 0 = lunedì. */
  days: number[];
  /** Primo giorno non ancora chiuso. */
  openFrom: Day;
  /** Giorno in cui è finito un impegno saltato. Ce n'è al massimo uno: gli arretrati non si accumulano. */
  recoverOn: Day | null;
  streak: number;
  best: number;
};

/** Il primo giorno libero dopo un salto: mai due impegni dello stesso ambito nella stessa giornata. */
export function nextFree(day: Day, days: number[]): Day | null {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(day, i);
    if (!days.includes(weekday(d))) return d;
  }
  return null;
}

/** Chiude i giorni finiti di un ambito. La serie conta gli impegni fatti: il riposo non la tocca. */
export function closeArea(input: AreaState & { today: Day; done: Day[]; pauses: { from: Day; to: Day }[] }) {
  let { recoverOn, streak, best } = input;
  const missed: Day[] = [];
  for (let day = input.openFrom; day < input.today; day = addDays(day, 1)) {
    const recovery = recoverOn === day;
    if (input.done.includes(day)) {
      streak++;
      best = Math.max(best, streak);
      if (recovery) recoverOn = null;
    } else if (input.pauses.some((p) => p.from <= day && day <= p.to)) {
      if (recovery) recoverOn = nextFree(day, input.days);
    } else if (recovery || input.days.includes(weekday(day))) {
      missed.push(day);
      streak = 0;
      if (recovery || !recoverOn) recoverOn = nextFree(day, input.days);
    }
  }
  return { streak, best, recoverOn, missed, openFrom: input.today > input.openFrom ? input.today : input.openFrom };
}

/** Cosa tocca oggi. `facoltativo`: l'ambito è nato oggi a orario già passato, quindi non farlo non è un salto. */
export function areaToday(a: AreaState, today: Day): "previsto" | "recupero" | "facoltativo" | "riposo" {
  if (a.recoverOn === today) return "recupero";
  if (!a.days.includes(weekday(today))) return "riposo";
  return a.openFrom > today ? "facoltativo" : "previsto";
}

/** Da quanti giorni prima di un esame gli allenamenti si accorciano. */
export const EXAM_WINDOW = 14;
const SHORT = 0.6;

/** Sotto esame viene prima lo studio: l'allenamento resta, ma più corto. */
export const shortMinutes = (minutes: number) => Math.min(minutes, Math.max(20, Math.round((minutes * SHORT) / 5) * 5));
export const shortSets = <T extends { sets: number }>(exercises: T[]): T[] => exercises.map((e) => ({ ...e, sets: Math.ceil(e.sets * SHORT) }));

export function nextAreaDay(a: AreaState, today: Day): Day {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, i);
    if (d === a.recoverOn || a.days.includes(weekday(d))) return d;
  }
  return addDays(today, 7);
}
