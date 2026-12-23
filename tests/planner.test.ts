import { describe, expect, it } from "vitest";
import { planExam, type PlannedTask } from "@/lib/planner";

const every = (m: number) => Array(7).fill(m) as number[];
const topics = (n: number, minutes: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, minutes }));
const byDay = (tasks: PlannedTask[]) =>
  tasks.reduce<Record<string, number>>((a, t) => ({ ...a, [t.day]: (a[t.day] ?? 0) + t.minutes }), {});

describe("planExam", () => {
  it("copre ogni argomento, in ordine, prima dell'esame", () => {
    const { tasks, missingMinutes } = planExam({ topics: topics(10, 60), today: "2027-01-04", examDate: "2027-01-25", weekly: every(120) });
    const study = tasks.filter((t) => t.kind === "studio");
    expect(new Set(study.map((t) => t.topicId)).size).toBe(10);
    expect(study.map((t) => t.day)).toEqual(study.map((t) => t.day).sort());
    expect(tasks.every((t) => t.day >= "2027-01-04" && t.day < "2027-01-25")).toBe(true);
    expect(missingMinutes).toBe(0);
  });

  it("comincia dal primo giorno utile anche se c'è molto tempo", () => {
    const { tasks } = planExam({ topics: topics(3, 40), today: "2027-01-04", examDate: "2027-03-04", weekly: every(120) });
    expect(tasks[0]!.day).toBe("2027-01-04");
  });

  it("mette i ripassi dopo tutto lo studio", () => {
    const { tasks } = planExam({ topics: topics(6, 60), today: "2027-01-04", examDate: "2027-01-24", weekly: every(120) });
    const lastStudy = tasks.filter((t) => t.kind === "studio").at(-1)!.day;
    const last = tasks.filter((t) => t.day > lastStudy);
    expect(last.every((t) => t.kind === "ripasso")).toBe(true);
    expect(new Set(last.map((t) => t.topicId)).size).toBe(6);
  });

  it("rispetta i giorni senza ore e il carico di altri esami", () => {
    const { tasks } = planExam({
      topics: topics(4, 50),
      today: "2027-01-04",
      examDate: "2027-01-18",
      weekly: [60, 60, 60, 60, 60, 0, 0],
      load: { "2027-01-05": 60 },
    });
    const days = Object.keys(byDay(tasks));
    for (const off of ["2027-01-05", "2027-01-09", "2027-01-10", "2027-01-16"]) expect(days).not.toContain(off);
  });

  it("con troppa materia non sfora le ore e dice quanto manca", () => {
    const { tasks, missingMinutes } = planExam({ topics: topics(20, 60), today: "2027-01-04", examDate: "2027-01-14", weekly: every(90) });
    for (const load of Object.values(byDay(tasks))) expect(load).toBeLessThanOrEqual(90);
    expect(missingMinutes).toBeGreaterThan(0);
    expect(new Set(tasks.filter((t) => t.kind === "studio").map((t) => t.topicId)).size).toBe(20);
  });

  it("mette qualcosa in ogni giorno utile, anche con poca materia", () => {
    for (const [n, minutes] of [[1, 40], [2, 90], [5, 60], [40, 66]] as const) {
      const { tasks } = planExam({ topics: topics(n, minutes), today: "2026-12-23", examDate: "2027-01-08", weekly: [120, 120, 120, 120, 120, 180, 0] });
      const days = Object.keys(byDay(tasks));
      expect(days).toHaveLength(14); // 16 giorni meno due domeniche a zero ore
      expect(days).not.toContain("2026-12-27");
      for (const day of days) expect(byDay(tasks)[day]).toBeLessThanOrEqual(180);
      expect(new Set(tasks.filter((t) => t.kind === "studio").map((t) => t.topicId)).size).toBe(n);
    }
  });

  it("più ore al giorno fanno finire prima e lasciano più giorni ai ripassi", () => {
    for (const [n, minutes] of [[5, 45], [15, 60], [40, 60]] as const) {
      const ends = [60, 120, 240, 480].map((free) => {
        const { tasks, missingMinutes } = planExam({ topics: topics(n, minutes), today: "2027-01-04", examDate: "2027-01-24", weekly: every(free) });
        expect(Object.keys(byDay(tasks))).toHaveLength(20);
        for (const load of Object.values(byDay(tasks))) expect(load).toBeLessThanOrEqual(free);
        const end = tasks.filter((t) => t.kind === "studio").at(-1)!.day;
        if (end < "2027-01-19") expect(missingMinutes).toBe(0);
        return end;
      });
      expect(ends).toEqual([...ends].sort().reverse());
      expect(ends.at(-1)! < ends[0]!).toBe(true);
    }
  });

  it("nei giorni liberati riprende tutti gli argomenti prima dei ripassi finali", () => {
    const { tasks } = planExam({ topics: topics(15, 60), today: "2027-01-04", examDate: "2027-01-24", weekly: every(240) });
    const end = tasks.filter((t) => t.kind === "studio").at(-1)!.day;
    const freed = tasks.filter((t) => t.day > end && t.day < "2027-01-20");
    expect(freed.every((t) => t.kind === "ripasso")).toBe(true);
    expect(new Set(freed.map((t) => t.topicId)).size).toBe(15);
  });

  it("finito lo studio, continua a far ripassare", () => {
    const { tasks } = planExam({ topics: topics(3, 0), reviews: topics(3, 60), today: "2027-01-04", examDate: "2027-01-14", weekly: every(120) });
    expect(Object.keys(byDay(tasks))).toHaveLength(10);
    expect(tasks.every((t) => t.kind === "ripasso")).toBe(true);
  });

  it("divide in parti gli argomenti lunghi", () => {
    const { tasks } = planExam({ topics: topics(1, 150), today: "2027-01-04", examDate: "2027-01-14", weekly: every(120) });
    expect(tasks.filter((t) => t.kind === "studio").map((t) => `${t.part}/${t.parts}`)).toEqual(["1/3", "2/3", "3/3"]);
  });

  it("regge pochissimi giorni e nessun giorno utile", () => {
    expect(planExam({ topics: topics(2, 40), today: "2027-01-04", examDate: "2027-01-05", weekly: every(120) }).tasks).toHaveLength(2);
    expect(planExam({ topics: topics(2, 40), today: "2027-01-04", examDate: "2027-01-04", weekly: every(120) })).toEqual({ tasks: [], missingMinutes: 80 });
    expect(planExam({ topics: topics(2, 40), today: "2027-01-04", examDate: "2027-01-10", weekly: every(0) }).tasks).toEqual([]);
  });

  it("un argomento con 0 minuti di studio ma in reviews genera solo ripasso", () => {
    const { tasks, missingMinutes } = planExam({
      topics: [
        { id: "known", minutes: 0 },
        { id: "study", minutes: 60 },
      ],
      reviews: [
        { id: "known", minutes: 60 },
        { id: "study", minutes: 60 },
      ],
      today: "2027-01-04",
      examDate: "2027-01-14",
      weekly: every(120),
    });
    expect(missingMinutes).toBe(0);
    const knownTasks = tasks.filter((t) => t.topicId === "known");
    expect(knownTasks.length).toBeGreaterThan(0);
    expect(knownTasks.every((t) => t.kind === "ripasso")).toBe(true);
  });
});
