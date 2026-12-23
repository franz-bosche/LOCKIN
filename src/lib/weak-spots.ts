import type { Check } from "@/db/schema";

export type SessionCheckRow = {
  topicId: string;
  topicTitle: string;
  startedAt: Date;
  endedAt: Date | null;
  checks: Check[] | null;
};

export type WeakItem = {
  question: string;
  given: string;
  answer: string;
  note: string;
  at: number;
};

export type WeakTopic = {
  topicId: string;
  topicTitle: string;
  mistakes: WeakItem[];
  latestAt: number;
};

export type WeakSpots = {
  hasChecks: boolean;
  topics: WeakTopic[];
};

/**
 * Estrae gli errori ancora aperti dalle verifiche ("superata" e "rifare").
 * Per ogni coppia (argomento, domanda) conta l'ultima risposta: se l'ultima è corretta, l'errore è recuperato.
 * Ordine degli argomenti: più errori aperti prima; a parità, errore più recente.
 */
export function buildWeakSpots(rows: SessionCheckRow[]): WeakSpots {
  const ordered = [...rows].sort((a, b) => (a.endedAt ?? a.startedAt).getTime() - (b.endedAt ?? b.startedAt).getTime());
  let hasChecks = false;

  const latestByKey = new Map<string, { topicId: string; topicTitle: string; check: Check; at: number }>();

  for (const row of ordered) {
    if (!row.checks?.length) continue;
    hasChecks = true;
    const at = (row.endedAt ?? row.startedAt).getTime();
    for (const check of row.checks) {
      const key = `${row.topicId}\0${check.question.trim()}`;
      latestByKey.set(key, { topicId: row.topicId, topicTitle: row.topicTitle, check, at });
    }
  }

  const byTopic = new Map<string, WeakTopic>();
  for (const entry of latestByKey.values()) {
    if (entry.check.ok) continue;
    const item: WeakItem = {
      question: entry.check.question,
      given: entry.check.given,
      answer: entry.check.answer,
      note: entry.check.note,
      at: entry.at,
    };
    const existing = byTopic.get(entry.topicId);
    if (existing) {
      existing.mistakes.push(item);
      if (entry.at > existing.latestAt) existing.latestAt = entry.at;
    } else {
      byTopic.set(entry.topicId, {
        topicId: entry.topicId,
        topicTitle: entry.topicTitle,
        mistakes: [item],
        latestAt: entry.at,
      });
    }
  }

  const topics = [...byTopic.values()].map((tp) => ({
    ...tp,
    mistakes: tp.mistakes.sort((a, b) => b.at - a.at),
  }));
  topics.sort((a, b) => b.mistakes.length - a.mistakes.length || b.latestAt - a.latestAt);

  return { hasChecks, topics };
}
