import { describe, expect, it } from "vitest";
import { buildCalendar, buildExamProgress, buildWeeklyHours } from "@/lib/progress";

describe("buildCalendar", () => {
  it("genera 60 giorni fino a oggi, distinguendo tenuto, saltato, pausa, vuoto, oggi e giorni senza dati", () => {
    const cal = buildCalendar("2027-03-01", [
      { day: "2027-02-28", outcome: "tenuto" },
      { day: "2027-02-27", outcome: "saltato" },
      { day: "2027-02-26", outcome: "pausa" },
      { day: "2027-02-25", outcome: "vuoto" },
    ]);

    expect(cal).toHaveLength(60);
    expect(cal[0]!.day).toBe("2027-01-01");
    expect(cal[0]!.state).toBe("nessuno");
    expect(cal.at(-1)).toEqual({ day: "2027-03-01", state: "oggi" });
    expect(cal.find((d) => d.day === "2027-02-28")!.state).toBe("tenuto");
    expect(cal.find((d) => d.day === "2027-02-27")!.state).toBe("saltato");
    expect(cal.find((d) => d.day === "2027-02-26")!.state).toBe("pausa");
    expect(cal.find((d) => d.day === "2027-02-25")!.state).toBe("vuoto");
  });
});

describe("buildWeeklyHours", () => {
  it("raggruppa i secondi per settimana nel fuso orario dell'utente (non UTC)", () => {
    // 2027-02-28 23:30 UTC è lunedì 2027-03-01 00:30 in Europe/Rome (settimana nuova!).
    const sessions = [
      { startedAt: new Date("2027-02-28T23:30:00Z"), seconds: 1800 },
      { startedAt: new Date("2027-02-28T10:00:00Z"), seconds: 3600 },
    ];

    const weeks = buildWeeklyHours(sessions, "2027-03-03", "Europe/Rome", 4);
    expect(weeks).toHaveLength(4);
    expect(weeks.at(-1)).toEqual({ weekStart: "2027-03-01", minutes: 30 });
    expect(weeks.at(-2)).toEqual({ weekStart: "2027-02-22", minutes: 60 });
    expect(weeks[0]!.minutes).toBe(0);
  });
});

describe("buildExamProgress", () => {
  it("conta un argomento chiuso solo quando tutte le parti di studio sono fatte (share >= 0.95 e niente aperto)", () => {
    const exams = [{ id: "e1", name: "Analisi", date: "2027-06-01" }];
    const topics = [
      { id: "t1", examId: "e1" }, // 2 parti fatte (0.5 + 0.5) -> chiuso
      { id: "t2", examId: "e1" }, // 1 fatta + 1 aperta -> non chiuso
      { id: "t3", examId: "e1" }, // solo ripasso fatto -> non chiuso
      { id: "t4", examId: "e1" }, // 1 fatta (0.5) + 1 persa (0.5) -> non chiuso
      { id: "t5", examId: "e1" }, // replan: 0.5 + 0.25 + 0.25 tutte fatte -> chiuso
    ];
    const tasks = [
      { topicId: "t1", kind: "studio" as const, status: "fatto" as const, share: 0.5 },
      { topicId: "t1", kind: "studio" as const, status: "fatto" as const, share: 0.5 },
      { topicId: "t2", kind: "studio" as const, status: "fatto" as const, share: 0.5 },
      { topicId: "t2", kind: "studio" as const, status: "da_fare" as const, share: 0.5 },
      { topicId: "t3", kind: "ripasso" as const, status: "fatto" as const, share: 0 },
      { topicId: "t4", kind: "studio" as const, status: "fatto" as const, share: 0.5 },
      { topicId: "t4", kind: "studio" as const, status: "perso" as const, share: 0.5 },
      { topicId: "t5", kind: "studio" as const, status: "fatto" as const, share: 0.5 },
      { topicId: "t5", kind: "studio" as const, status: "fatto" as const, share: 0.25 },
      { topicId: "t5", kind: "studio" as const, status: "fatto" as const, share: 0.25 },
    ];

    expect(buildExamProgress(exams, topics, tasks)).toEqual([
      { id: "e1", name: "Analisi", date: "2027-06-01", closedTopics: 2, knownTopics: 0, totalTopics: 5 },
    ]);
  });

  it("un argomento known non è contato tra i chiusi con verifica ma in knownTopics", () => {
    const exams = [{ id: "e1", name: "Analisi", date: "2027-06-01" }];
    const topics = [
      { id: "t1", examId: "e1", known: true },
      { id: "t2", examId: "e1", known: false },
    ];
    const tasks = [
      { topicId: "t1", kind: "studio" as const, status: "fatto" as const, share: 1 },
      { topicId: "t2", kind: "studio" as const, status: "fatto" as const, share: 1 },
    ];

    expect(buildExamProgress(exams, topics, tasks)).toEqual([
      { id: "e1", name: "Analisi", date: "2027-06-01", closedTopics: 1, knownTopics: 1, totalTopics: 2 },
    ]);
  });
});
