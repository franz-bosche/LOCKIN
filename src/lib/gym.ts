import type { Day } from "./time";

/** Un esercizio della scheda. `reps` resta testo: "8", "6-8", "30 s" o "max". */
export type Exercise = { name: string; sets: number; reps: string; note: string };
export type Workout = { name: string; exercises: Exercise[] };
/** kg a zero vuol dire a corpo libero. */
export type LoggedSet = { kg: number; reps: number };
/** Copia dell'esercizio nel giorno in cui è stato fatto: cambiare la scheda non riscrive il passato. */
export type LoggedExercise = Exercise & { done: LoggedSet[] };
export type PastWorkout = { day: Day; log: LoggedExercise[] };

export const MAX_WORKOUTS = 6;
export const MAX_EXERCISES = 15;
export const MAX_SETS = 10;
/** Quante serie servono per chiudere, come per il timer: abbastanza da non barare, senza punire chi trova la macchina occupata. */
const MIN_SHARE = 0.6;

const LINE = /^(.*?\S)[\s:,–-]*?\s(\d{1,3})\s*[x×]\s*(max|\d{1,3}(?:\s*[-–/]\s*\d{1,3})?(?:\s*(?:secondi|sec|s|")(?![\p{L}]))?)(?=$|[\s,;:(.–-])[\s,;:–-]*(.*)$/iu;

/** Legge la scheda scritta a mano: una riga per esercizio ("Panca piana 4x8"), ogni altra riga è il titolo di un allenamento. */
export function parseSheet(text: string): { workouts: Workout[]; error?: string } {
  const workouts: Workout[] = [];
  const fail = (error: string) => ({ workouts, error });
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^[\s•*#-]+/, "").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const m = LINE.exec(line);
    if (!m) {
      workouts.push({ name: line.replace(/:$/, "").slice(0, 60), exercises: [] });
      continue;
    }
    if (!workouts.length) workouts.push({ name: "Allenamento", exercises: [] });
    const name = m[1]!.slice(0, 80);
    const sets = Number(m[2]);
    if (sets < 1 || sets > MAX_SETS) return fail(`"${name}": le serie vanno da 1 a ${MAX_SETS}. Prima le serie, poi le ripetizioni: 4x8.`);
    const reps = m[3]!.toLowerCase().replace(/\s*[-–/]\s*/, "-").replace(/\s*(secondi|sec|s|")$/, " s");
    const { exercises } = workouts.at(-1)!;
    if (exercises.some((e) => sameName(e.name, name))) return fail(`"${name}" compare due volte in ${workouts.at(-1)!.name}. Uniscili in una riga sola.`);
    exercises.push({ name, sets, reps, note: m[4]!.slice(0, 120) });
  }
  if (!workouts.length) return fail("Scrivi almeno un esercizio.");
  const empty = workouts.find((w) => !w.exercises.length);
  if (empty) return fail(`Sotto "${empty.name}" non c'è nessun esercizio. Se è un esercizio, aggiungi serie e ripetizioni: ${empty.name} 3x10.`);
  if (workouts.length > MAX_WORKOUTS) return fail(`Al massimo ${MAX_WORKOUTS} allenamenti diversi.`);
  if (workouts.some((w) => w.exercises.length > MAX_EXERCISES)) return fail(`Al massimo ${MAX_EXERCISES} esercizi per allenamento.`);
  if (new Set(workouts.map((w) => key(w.name))).size < workouts.length) return fail("Due allenamenti hanno lo stesso titolo. Cambiane uno.");
  return { workouts };
}

export const exerciseText = (e: Exercise) => `${e.name} ${e.sets}x${e.reps}${e.note ? `, ${e.note}` : ""}`;
export const sheetText = (workouts: Workout[]) => workouts.map((w) => [w.name, ...w.exercises.map(exerciseText)].join("\n")).join("\n\n");

/** Rimette in riga quello che risponde l'AI, così passa dalla stessa lettura di una scheda scritta a mano. */
export function sheetFromAi(workouts: { name: string; exercises: { name: string; sets: number; reps: string; note: string }[] }[]) {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const plain = (s: string) => clean(s.replace(/(\d)\s*[x×]\s*(?=\d|max)/gi, "$1 per "));
  return sheetText(
    workouts
      .filter((w) => w.exercises.length)
      .slice(0, MAX_WORKOUTS)
      .map((w, i) => ({
        name: plain(w.name) || `Allenamento ${i + 1}`,
        exercises: w.exercises.slice(0, MAX_EXERCISES).map((e) => ({
          name: plain(e.name),
          sets: Math.min(MAX_SETS, Math.max(1, Math.round(e.sets) || 1)),
          reps: /^(max|\d{1,3}(\s*[-–]\s*\d{1,3})?(\s*(secondi|sec|s))?)$/i.test(clean(e.reps)) ? clean(e.reps) : (/\d{1,3}/.exec(e.reps)?.[0] ?? "10"),
          note: clean(e.note),
        })),
      })),
  );
}

const key = (name: string) => name.trim().toLowerCase();
const sameName = (a: string, b: string) => key(a) === key(b);

/** Gli allenamenti girano in ordine. Dopo un salto tocca ancora a quello saltato, perché conta l'ultimo fatto. */
export function nextWorkout(sheet: Workout[] | null, lastDone: string | null): Workout | null {
  if (!sheet?.length) return null;
  const last = lastDone === null ? -1 : sheet.findIndex((w) => sameName(w.name, lastDone));
  return sheet[(last + 1) % sheet.length]!;
}

export const startLog = (w: Workout): LoggedExercise[] => w.exercises.map((e) => ({ ...e, done: [] }));

/** Quante serie mancano per poter chiudere. Senza scheda non ne serve nessuna. */
export function missingSets(log: LoggedExercise[] | null) {
  if (!log) return 0;
  const planned = log.reduce((n, e) => n + e.sets, 0);
  return Math.max(0, Math.ceil(planned * MIN_SHARE) - log.reduce((n, e) => n + e.done.length, 0));
}

/** Le serie dell'ultima volta. `past` va dal più recente al più vecchio. */
export function lastTime(name: string, past: PastWorkout[]): LoggedSet[] {
  for (const p of past) {
    const found = p.log.find((e) => sameName(e.name, name) && e.done.length);
    if (found) return found.done;
  }
  return [];
}

/** La serie migliore: più peso, a parità di peso più ripetizioni. */
export const bestSet = (sets: LoggedSet[]): LoggedSet | null =>
  sets.reduce<LoggedSet | null>((b, s) => (!b || s.kg > b.kg || (s.kg === b.kg && s.reps > b.reps) ? s : b), null);

const number = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
export const isTimed = (reps: string) => reps.endsWith(" s");
export function setText(s: LoggedSet, reps: string) {
  const amount = `${s.reps}${isTimed(reps) ? " s" : ""}`;
  return s.kg ? `${number(s.kg)} kg × ${amount}` : isTimed(reps) ? amount : `${amount} ${s.reps === 1 ? "ripetizione" : "ripetizioni"}`;
}

/** Quanto è cambiato tra due serie, in una frase corta. */
export function change(from: LoggedSet, to: LoggedSet, reps: string) {
  const kg = Math.round((to.kg - from.kg) * 100) / 100;
  const diff = kg || to.reps - from.reps;
  if (!diff) return "come prima";
  return `${diff > 0 ? "+" : "−"}${number(Math.abs(diff))} ${kg ? "kg" : isTimed(reps) ? "secondi" : Math.abs(diff) === 1 ? "ripetizione" : "ripetizioni"}`;
}

/** Per ogni esercizio la serie migliore di ogni volta, dalla più recente. Prima gli esercizi fatti da poco. */
export function gymProgress(past: PastWorkout[]) {
  const rows = new Map<string, { name: string; reps: string; times: { day: Day; best: LoggedSet }[] }>();
  for (const p of past)
    for (const e of p.log) {
      const best = bestSet(e.done);
      if (!best) continue;
      const row = rows.get(key(e.name)) ?? { name: e.name, reps: e.reps, times: [] };
      row.times.push({ day: p.day, best });
      rows.set(key(e.name), row);
    }
  return [...rows.values()];
}
