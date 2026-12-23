import { addDays, weekday, type Day } from "./time";

export type PlanTopic = { id: string; minutes: number };
export type PlannedTask = {
  topicId: string;
  kind: "studio" | "ripasso";
  day: Day;
  minutes: number;
  part: number;
  parts: number;
};
export type Plan = {
  tasks: PlannedTask[];
  /** Minuti di studio che servirebbero ma non ci stanno nel tempo dichiarato. */
  missingMinutes: number;
};

export type PlanInput = {
  topics: PlanTopic[];
  /** Argomenti da ripassare prima dell'esame. Se manca, tutti. */
  reviews?: PlanTopic[];
  today: Day;
  examDate: Day;
  /** Minuti disponibili per giorno della settimana, da lunedì a domenica. */
  weekly: number[];
  /** Minuti già occupati da altri esami. */
  load?: Record<Day, number>;
};

const MIN_FREE = 20;
const MAX_CHUNK = 60;
/** Con poca materia le sessioni si accorciano fino a qui, per averne una in ogni giorno. */
const SHORT_CHUNK = 25;
const MIN_CHUNK = 10;
const REVIEW_SHARE = 0.2;
/** Parte delle ore dichiarate da riempire quando c'è tempo: il resto è margine per imprevisti e flashcard. */
const FILL = 0.75;

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

type Slot = { day: Day; free: number };
type Chunk = Omit<PlannedTask, "day">;

/**
 * Distribuisce i blocchi in ordine, in proporzione allo spazio di ogni giorno.
 * Un blocco non viene mai spezzato: conta un suo solo punto, che scorre dall'inizio del primo blocco
 * alla fine dell'ultimo. Così si comincia subito e si arriva fino in fondo.
 * Se il giorno sfora, i suoi blocchi vengono accorciati per rientrare.
 */
function spread(chunks: Chunk[], slots: Slot[]): PlannedTask[] {
  const work = sum(chunks.map((c) => c.minutes));
  const space = sum(slots.map((s) => s.free));
  if (!work || !space) return [];

  const buckets = slots.map(() => [] as Chunk[]);
  let done = 0;
  let index = 0;
  let edge = (slots[0]!.free / space) * work;
  for (const chunk of chunks) {
    const anchor = done + chunk.minutes * (done / work);
    while (anchor > edge && index < slots.length - 1) {
      index++;
      edge += (slots[index]!.free / space) * work;
    }
    buckets[index]!.push(chunk);
    done += chunk.minutes;
  }

  return buckets.flatMap((all, i) => {
    const { day, free } = slots[i]!;
    // I ripassi che non ci stanno saltano; lo studio invece va sempre coperto tutto.
    const bucket = all[0]?.kind === "ripasso" ? all.slice(0, Math.floor(free / MIN_CHUNK)) : all;
    const load = sum(bucket.map((c) => c.minutes));
    const factor = load > free ? free / load : 1;
    return bucket.map((c) => ({
      ...c,
      day,
      minutes: factor < 1 ? Math.max(MIN_CHUNK, Math.floor((c.minutes * factor) / 5) * 5) : c.minutes,
    }));
  });
}

function studyChunks(topics: PlanTopic[], days: number): Chunk[] {
  const longest = Math.min(MAX_CHUNK, Math.max(SHORT_CHUNK, Math.ceil(sum(topics.map((t) => t.minutes)) / Math.max(1, days))));
  return topics.filter((t) => t.minutes > 0).flatMap((t) => {
    const parts = Math.max(1, Math.ceil(t.minutes / longest));
    return Array.from({ length: parts }, (_, i) => ({
      topicId: t.id,
      kind: "studio" as const,
      minutes: round5(t.minutes / parts),
      part: i + 1,
      parts,
    }));
  });
}

export const reviewMinutes = (t: Pick<PlanTopic, "minutes">) => Math.max(15, round5(t.minutes / 3));

/**
 * Lo studio va nei primi giorni che bastano a contenerlo: più ore ci sono, prima finisce.
 * Se non ci sta comodo, occupa tutti i giorni che ha.
 */
function planStudy(topics: PlanTopic[], slots: Slot[]): { study: PlannedTask[]; missing: number } {
  const work = sum(topics.map((t) => t.minutes));
  let space = 0;
  for (let n = 1; ; n++) {
    space += slots[n - 1]!.free * FILL;
    const last = n === slots.length;
    if (!last && space < work) continue;
    const chunks = studyChunks(topics, n);
    const study = spread(chunks, slots.slice(0, n));
    const missing = Math.max(0, sum(chunks.map((c) => c.minutes)) - sum(study.map((t) => t.minutes)));
    if (last || !missing) return { study, missing };
  }
}

/**
 * Nessun giorno utile resta vuoto: dove manca lo studio si ripassano gli argomenti già visti che non si toccano da più tempo.
 * Se i giorni vuoti sono pochi se ne mettono più di uno, per riprenderli tutti finché c'è spazio.
 */
function fillGaps(tasks: PlannedTask[], slots: Slot[], topics: PlanTopic[]): PlannedTask[] {
  const toStudy = new Set(tasks.filter((t) => t.kind === "studio").map((t) => t.topicId));
  const lastSeen = new Map<string, number>();
  const empty = slots.filter((s) => !tasks.some((t) => t.day === s.day)).length;
  const perDay = Math.ceil(topics.length / Math.max(1, empty));
  return slots.flatMap(({ day, free }, i) => {
    let mine = tasks.filter((t) => t.day === day);
    if (!mine.length) {
      const oldest = topics
        .filter((t) => lastSeen.has(t.id) || !toStudy.has(t.id))
        .sort((a, b) => (lastSeen.get(a.id) ?? -1) - (lastSeen.get(b.id) ?? -1));
      let used = 0;
      for (const t of oldest.slice(0, perDay)) {
        const minutes = Math.min(free, reviewMinutes(t));
        if (used && used + minutes > free * FILL) break;
        mine.push({ topicId: t.id, kind: "ripasso", day, minutes, part: 1, parts: 1 });
        used += minutes;
      }
    }
    mine.forEach((t) => lastSeen.set(t.topicId, i));
    return mine;
  });
}

export function planExam({ topics, reviews = topics, today, examDate, weekly, load = {} }: PlanInput): Plan {
  const slots: Slot[] = [];
  for (let day = today; day < examDate; day = addDays(day, 1)) {
    const free = (weekly[weekday(day)] ?? 0) - (load[day] ?? 0);
    if (free >= MIN_FREE) slots.push({ day, free });
  }

  const reviewDays = slots.length >= 4 ? Math.max(1, Math.round(slots.length * REVIEW_SHARE)) : 0;
  if (!slots.length) return { tasks: [], missingMinutes: sum(studyChunks(topics, 0).map((c) => c.minutes)) };

  const { study, missing } = planStudy(topics, slots.slice(0, slots.length - reviewDays));
  const review = reviewDays
    ? spread(
        reviews.map((t) => ({
          topicId: t.id,
          kind: "ripasso" as const,
          minutes: reviewMinutes(t),
          part: 1,
          parts: 1,
        })),
        slots.slice(-reviewDays),
      )
    : [];

  return {
    tasks: fillGaps([...study, ...review], slots, reviews.length ? reviews : topics),
    missingMinutes: missing,
  };
}
