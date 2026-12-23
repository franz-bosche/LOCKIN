import { describe, expect, it } from "vitest";
import { buildWeakSpots, type SessionCheckRow } from "@/lib/weak-spots";

const t = (iso: string) => new Date(iso);

describe("buildWeakSpots", () => {
  it("ignora checks null e segnala hasChecks = false se non c'è nessuna verifica", () => {
    expect(
      buildWeakSpots([
        { topicId: "t1", topicTitle: "Limiti", startedAt: t("2027-01-01T10:00:00Z"), endedAt: null, checks: null },
      ]),
    ).toEqual({ hasChecks: false, topics: [] });
  });

  it("include anche gli errori di una verifica superata e nasconde gli errori recuperati dall'ultima risposta", () => {
    const rows: SessionCheckRow[] = [
      {
        topicId: "t1",
        topicTitle: "Limiti",
        startedAt: t("2027-01-01T10:00:00Z"),
        endedAt: t("2027-01-01T10:30:00Z"),
        checks: [
          { question: "Q1", answer: "A1", given: "sbagliata", ok: false, note: "Manca il limite." },
          { question: "Q2", answer: "A2", given: "sbagliata 2", ok: false, note: "Rivedi la definizione." },
        ],
      },
      {
        topicId: "t1",
        topicTitle: "Limiti",
        startedAt: t("2027-01-02T10:00:00Z"),
        endedAt: t("2027-01-02T10:30:00Z"),
        checks: [
          { question: "Q1", answer: "A1", given: "giusta ora", ok: true, note: "Corretta." },
          { question: "Q3", answer: "A3", given: "boh", ok: false, note: "Errore su Q3." },
        ],
      },
    ];

    const res = buildWeakSpots(rows);
    expect(res.hasChecks).toBe(true);
    expect(res.topics).toHaveLength(1);
    expect(res.topics[0]!.mistakes.map((m) => m.question)).toEqual(["Q3", "Q2"]);
  });

  it("ordina per numero di errori aperti decrescente e, a parità, per errore più recente", () => {
    const rows: SessionCheckRow[] = [
      {
        topicId: "t1",
        topicTitle: "Uno vecchio",
        startedAt: t("2027-01-01T10:00:00Z"),
        endedAt: t("2027-01-01T10:10:00Z"),
        checks: [{ question: "Q1", answer: "A1", given: "x", ok: false, note: "n1" }],
      },
      {
        topicId: "t2",
        topicTitle: "Due errori",
        startedAt: t("2027-01-01T09:00:00Z"),
        endedAt: t("2027-01-01T09:10:00Z"),
        checks: [
          { question: "Q1", answer: "A1", given: "x", ok: false, note: "n1" },
          { question: "Q2", answer: "A2", given: "y", ok: false, note: "n2" },
        ],
      },
      {
        topicId: "t3",
        topicTitle: "Uno recente",
        startedAt: t("2027-01-05T10:00:00Z"),
        endedAt: t("2027-01-05T10:10:00Z"),
        checks: [{ question: "Q1", answer: "A1", given: "x", ok: false, note: "n1" }],
      },
    ];

    const res = buildWeakSpots(rows);
    expect(res.topics.map((tp) => tp.topicId)).toEqual(["t2", "t3", "t1"]);
  });
});
