import { describe, expect, it } from "vitest";
import { gradeSimulation, isSimulationExpired, pickSimulationQuestions, remainingSimulationSeconds, SIMULATION_SECONDS, type TopicPool } from "@/lib/simulation";

describe("gradeSimulation", () => {
  it("calcola 30 su 30 se tutte giuste (niente lode)", () => {
    expect(gradeSimulation(["giusta", "giusta", "giusta", "giusta", "giusta", "giusta"])).toEqual({
      grade: 30,
      passed: true,
      label: "30/30",
    });
  });

  it("calcola voti misti (giusta=1, parziale=0.5, sbagliata=0) e insufficiente sotto 18", () => {
    // 4 giuste + 1 parziale + 1 sbagliata = 4.5 / 6 * 30 = 22.5 -> 23
    expect(gradeSimulation(["giusta", "giusta", "giusta", "giusta", "parziale", "sbagliata"])).toEqual({
      grade: 23,
      passed: true,
      label: "23/30",
    });
    // 3 giuste + 1 parziale + 2 sbagliate = 3.5 / 6 * 30 = 17.5 -> 18 (sufficiente)
    expect(gradeSimulation(["giusta", "giusta", "giusta", "parziale", "sbagliata", "sbagliata"])).toEqual({
      grade: 18,
      passed: true,
      label: "18/30",
    });
    // 3 giuste + 3 sbagliate = 15 -> insufficiente
    expect(gradeSimulation(["giusta", "giusta", "giusta", "sbagliata", "sbagliata", "sbagliata"])).toEqual({
      grade: 15,
      passed: false,
      label: "15/30 — insufficiente",
    });
    // tutte sbagliate/vuote -> 0 insufficiente
    expect(gradeSimulation(["sbagliata", "sbagliata", "sbagliata", "sbagliata", "sbagliata", "sbagliata"])).toEqual({
      grade: 0,
      passed: false,
      label: "0/30 — insufficiente",
    });
  });
});

describe("pickSimulationQuestions", () => {
  const qs = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ question: `${prefix}-Q${i + 1}`, answer: `A${i + 1}` }));

  it("restituisce null se ci sono meno di 6 domande pronte", () => {
    const pool: TopicPool[] = [{ id: "t1", title: "Uno", priority: true, questions: qs("t1", 5) }];
    expect(pickSimulationQuestions(pool, new Set(), 6, () => 0.5)).toBeNull();
  });

  it("sceglie 6 argomenti diversi se ce ne sono almeno 6, dando priorità a chiusi/known e domande non usate", () => {
    const pool: TopicPool[] = [
      { id: "p1", title: "P1", priority: true, questions: qs("p1", 3) },
      { id: "p2", title: "P2", priority: true, questions: qs("p2", 3) },
      { id: "p3", title: "P3", priority: true, questions: qs("p3", 3) },
      { id: "n1", title: "N1", priority: false, questions: qs("n1", 3) },
      { id: "n2", title: "N2", priority: false, questions: qs("n2", 3) },
      { id: "n3", title: "N3", priority: false, questions: qs("n3", 3) },
      { id: "n4", title: "N4", priority: false, questions: qs("n4", 3) },
    ];
    const used = new Set(["p1-Q1", "p1-Q2"]);
    const picked = pickSimulationQuestions(pool, used, 6, () => 0.5)!;
    expect(picked).toHaveLength(6);
    // Tutti argomenti diversi
    expect(new Set(picked.map((x) => x.topicId)).size).toBe(6);
    // Tutti e 3 gli argomenti prioritari presenti
    expect(picked.filter((x) => x.topicId.startsWith("p"))).toHaveLength(3);
    // Per p1 ha scelto la domanda non ancora usata (p1-Q3)
    expect(picked.find((x) => x.topicId === "p1")!.question).toBe("p1-Q3");
  });

  it("distribuisce le domande il più possibile se ci sono meno di 6 argomenti pronti", () => {
    const pool: TopicPool[] = [
      { id: "t1", title: "Uno", priority: true, questions: qs("t1", 4) },
      { id: "t2", title: "Due", priority: true, questions: qs("t2", 4) },
    ];
    const picked = pickSimulationQuestions(pool, new Set(), 6, () => 0.5)!;
    expect(picked).toHaveLength(6);
    expect(picked.filter((x) => x.topicId === "t1")).toHaveLength(3);
    expect(picked.filter((x) => x.topicId === "t2")).toHaveLength(3);
  });
});

describe("timer simulazione", () => {
  it("calcola i secondi rimasti e la scadenza con margine", () => {
    const start = new Date("2027-01-01T10:00:00Z");
    expect(remainingSimulationSeconds(start, new Date("2027-01-01T10:10:00Z"))).toBe(SIMULATION_SECONDS - 600);
    expect(remainingSimulationSeconds(start, new Date("2027-01-01T11:00:00Z"))).toBe(0);
    expect(isSimulationExpired(start, new Date("2027-01-01T10:45:10Z"), 15)).toBe(false);
    expect(isSimulationExpired(start, new Date("2027-01-01T10:45:20Z"), 15)).toBe(true);
  });
});
