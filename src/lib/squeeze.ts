/** Un impegno aperto di oggi. `floor` è il minimo a cui si può ridurre; `must` non può passare a un altro giorno. */
export type OpenToday = { id: string; minutes: number; floor: number; must: boolean };

/** Quanto si può andare oltre le ore del giorno, e solo se non basta accorciare. */
export const OVERRUN = 30;
/** Un argomento arretrato si riduce al massimo a metà del suo tempo: sotto non è più studiare. */
const HALF = 0.5;
const MIN = 10;

export const squeezeFloor = (minutes: number, planned: number) => Math.min(minutes, Math.max(MIN, Math.ceil((planned * HALF) / 5) * 5));

/**
 * Fa stare nelle ore di oggi gli impegni di oggi e gli arretrati. Prima si accorciano tutti insieme;
 * se nemmeno al minimo ci stanno, si sfora di poco e il resto passa ai giorni dopo. L'ordine è la priorità.
 */
export function squeezeDay(tasks: OpenToday[], capacity: number, doneMinutes = 0) {
  const total = tasks.reduce((n, t) => n + t.minutes, 0);
  const free = Math.max(0, capacity - doneMinutes);
  if (total <= free) return { minutes: new Map<string, number>(), slide: [] as string[] };

  const limit = capacity ? Math.max(0, capacity + OVERRUN - doneMinutes) : 0;
  let used = tasks.filter((t) => t.must).reduce((n, t) => n + t.floor, 0);
  let full = false;
  const kept = tasks.filter((t) => {
    if (t.must) return true;
    // Un giorno di studio ha sempre almeno un impegno, anche se da solo è più lungo delle ore.
    const first = !used && !doneMinutes && capacity > 0;
    full ||= !first && used + t.floor > limit;
    if (!full) used += t.floor;
    return !full;
  });

  // Quello che avanza sopra i minimi si ridà a tutti in proporzione.
  const wanted = kept.reduce((n, t) => n + t.minutes, 0);
  const spare = wanted > used ? Math.min(1, Math.max(0, free - used) / (wanted - used)) : 0;
  const minutes = new Map<string, number>();
  for (const t of kept) {
    const next = Math.max(t.floor, Math.floor((t.floor + (t.minutes - t.floor) * spare) / 5) * 5);
    if (next < t.minutes) minutes.set(t.id, next);
  }
  return { minutes, slide: tasks.filter((t) => !kept.includes(t)).map((t) => t.id) };
}
