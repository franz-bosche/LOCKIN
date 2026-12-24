import { describe, expect, it } from "vitest";
import { closeWeeks, forecast, monday, parseStages, stagesFromAi, stagesText, weekTarget } from "@/lib/hobby";

// 2027-01-04 è lunedì.
const base = { weekly: 210, from: "2027-01-04", pauses: [], exams: [] };
const h = (n: number) => n * 3600;

describe("ore a settimana", () => {
  it("chiede tutto in una settimana piena, meno se inizia a metà, in pausa o sotto esame", () => {
    expect(monday("2027-01-10")).toBe("2027-01-04");
    expect(weekTarget("2027-01-04", base)).toBe(210);
    expect(weekTarget("2027-01-04", { ...base, from: "2027-01-09" })).toBe(60);
    expect(weekTarget("2027-01-04", { ...base, pauses: [{ from: "2027-01-05", to: "2027-01-20" }] })).toBe(30);
    expect(weekTarget("2027-01-04", { ...base, pauses: [{ from: "2027-01-01", to: "2027-01-20" }] })).toBe(0);
    expect(weekTarget("2027-01-04", { ...base, exams: ["2027-01-24"] })).toBe(125);
    expect(weekTarget("2027-01-04", { ...base, exams: ["2027-01-25"] })).toBe(210);
    expect(weekTarget("2027-01-04", { ...base, exams: ["2027-01-03"] })).toBe(210);
  });
  it("la serie conta le settimane tenute e la settimana in corso resta aperta", () => {
    const run = (done: { day: string; seconds: number }[], more = {}) => closeWeeks({ ...base, streak: 2, best: 2, today: "2027-01-20", done, ...more });
    expect(run([{ day: "2027-01-05", seconds: h(2) }, { day: "2027-01-10", seconds: h(1.5) }, { day: "2027-01-17", seconds: h(4) }])).toMatchObject({ streak: 4, best: 4, openFrom: "2027-01-18" });
    expect(run([{ day: "2027-01-05", seconds: h(4) }, { day: "2027-01-18", seconds: h(9) }])).toMatchObject({ streak: 0, best: 3, openFrom: "2027-01-18" });
    expect(run([], { pauses: [{ from: "2027-01-04", to: "2027-01-17" }] })).toMatchObject({ streak: 2 });
    expect(run([], { from: "2027-01-19" })).toMatchObject({ streak: 2, best: 2, openFrom: "2027-01-19" });
  });
});

describe("tappe", () => {
  it("legge una tappa per riga con le ore in fondo, se ci sono", () => {
    const { stages, error } = parseStages("1. Tre accordi senza fermarsi, 4 h\n- Strofa a tempo: 90 min\n\nTutta la canzone (2,5 ore)\nSuonarla a 3 amici");
    expect(error).toBeUndefined();
    expect(stages.map((s) => [s.title, s.minutes])).toEqual([["Tre accordi senza fermarsi", 240], ["Strofa a tempo", 90], ["Tutta la canzone", 150], ["Suonarla a 3 amici", null]]);
    expect(parseStages(stagesText(stages)).stages).toEqual(stages);
    expect(parseStages("").error).toContain("almeno una");
    expect(parseStages("A\na").error).toContain("due volte");
  });
  it("una riga lunghissima non blocca il server", () => {
    const start = performance.now();
    parseStages(`a${" -".repeat(5000)}!`);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it("quello che scrive l'AI si rilegge sempre", () => {
    const { stages } = parseStages(stagesFromAi([{ title: "Uno\ndue", hours: 0 }, { title: "uno due", hours: 3 }, { title: "Tre", hours: 999 }]));
    expect(stages.map((s) => [s.title, s.minutes])).toEqual([["Uno due", 60], ["Tre", 12000]]);
  });
  it("dice quando si arriva e quanto serve per la scadenza", () => {
    const { stages } = parseStages("A, 4 h\nB, 6 h");
    expect(forecast(stages, 60, 180, "2027-01-04", null)).toEqual({ end: "2027-01-25", needed: null });
    expect(forecast(stages, 0, 180, "2027-01-04", "2027-01-18")).toEqual({ end: "2027-01-28", needed: 300 });
    expect(forecast(parseStages("A, 4 h\nB").stages, 0, 180, "2027-01-04", null)).toBeNull();
  });
});
