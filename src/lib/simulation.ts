import type { Question, SimulationJudgment, SimulationQuestion } from "@/db/schema";

export const SIMULATION_QUESTIONS = 6;
export const SIMULATION_MINUTES = 45;
export const SIMULATION_SECONDS = SIMULATION_MINUTES * 60;
/** Margine breve dopo la scadenza del timer per accettare l'ultimo salvataggio in volo. */
export const SIMULATION_GRACE_SECONDS = 15;

export type TopicPool = {
  id: string;
  title: string;
  /** True se l'argomento è già chiuso con verifica o segnato "Lo so già". */
  priority: boolean;
  questions: Question[];
};

const shuffle = <T>(items: T[], rng: () => number): T[] =>
  items
    .map((item) => ({ item, sort: rng() }))
    .sort((a, b) => a.sort - b.sort)
    .map((x) => x.item);

/**
 * Sceglie `count` domande già pronte dagli argomenti dell'esame.
 * - Preferisce argomenti già chiusi o "Lo so già" (`priority: true`), poi gli altri.
 * - Preferisce domande non ancora usate nelle simulazioni precedenti.
 * - Se ci sono almeno `count` argomenti pronti, sceglie tutti argomenti diversi; altrimenti li distribuisce il più possibile.
 * - Restituisce null se le domande pronte totali sono meno di `count`.
 */
export function pickSimulationQuestions(
  topics: TopicPool[],
  usedQuestions: Set<string>,
  count = SIMULATION_QUESTIONS,
  rng: () => number = Math.random,
): SimulationQuestion[] | null {
  const queues = [
    ...shuffle(topics.filter((t) => t.priority && t.questions.length > 0), rng),
    ...shuffle(topics.filter((t) => !t.priority && t.questions.length > 0), rng),
  ].map((t) => {
    const fresh = shuffle(
      t.questions.filter((q) => !usedQuestions.has(q.question.trim())),
      rng,
    );
    const seen = shuffle(
      t.questions.filter((q) => usedQuestions.has(q.question.trim())),
      rng,
    );
    return {
      topicId: t.id,
      topicTitle: t.title,
      items: [...fresh, ...seen],
    };
  });

  const totalAvailable = queues.reduce((sum, q) => sum + q.items.length, 0);
  if (totalAvailable < count) return null;

  const picked: SimulationQuestion[] = [];
  while (picked.length < count) {
    let progressed = false;
    for (const q of queues) {
      if (picked.length >= count) break;
      const next = q.items.shift();
      if (!next) continue;
      picked.push({
        topicId: q.topicId,
        topicTitle: q.topicTitle,
        question: next.question,
        answer: next.answer,
      });
      progressed = true;
    }
    if (!progressed) break;
  }

  return picked.length === count ? picked : null;
}

const POINTS: Record<SimulationJudgment, number> = {
  giusta: 1,
  parziale: 0.5,
  sbagliata: 0,
};

/** Calcola il voto in trentesimi dal codice (niente lode, sotto 18 insufficiente). */
export function gradeSimulation(verdicts: SimulationJudgment[]): { grade: number; passed: boolean; label: string } {
  if (!verdicts.length) return { grade: 0, passed: false, label: "0/30 — insufficiente" };
  const points = verdicts.reduce((sum, v) => sum + POINTS[v], 0);
  const grade = Math.min(30, Math.max(0, Math.round((points / verdicts.length) * 30)));
  const passed = grade >= 18;
  return { grade, passed, label: passed ? `${grade}/30` : `${grade}/30 — insufficiente` };
}

export function remainingSimulationSeconds(startedAt: Date, now = new Date()): number {
  const elapsed = Math.floor((now.getTime() - startedAt.getTime()) / 1000);
  return Math.max(0, SIMULATION_SECONDS - Math.max(0, elapsed));
}

export function isSimulationExpired(startedAt: Date, now = new Date(), graceSeconds = 0): boolean {
  return now.getTime() - startedAt.getTime() > (SIMULATION_SECONDS + graceSeconds) * 1000;
}
