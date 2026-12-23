import { describe, expect, it } from "vitest";
import { change, gymProgress, lastTime, missingSets, nextWorkout, parseSheet, setText, sheetFromAi, sheetText, startLog } from "@/lib/gym";

const one = (line: string) => parseSheet(line).workouts[0]?.exercises[0];

describe("lettura della scheda", () => {
  it.each([
    ["Panca piana 4x8", { name: "Panca piana", sets: 4, reps: "8", note: "" }],
    ["- Panca piana: 4 x 8-10, recupero 2 minuti", { name: "Panca piana", sets: 4, reps: "8-10", note: "recupero 2 minuti" }],
    ["Trazioni 3xmax", { name: "Trazioni", sets: 3, reps: "max", note: "" }],
    ["Plank 3x30s", { name: "Plank", sets: 3, reps: "30 s", note: "" }],
    ["Plank 3 × 30 sec", { name: "Plank", sets: 3, reps: "30 s", note: "" }],
    ["Panca 30 gradi 3x10", { name: "Panca 30 gradi", sets: 3, reps: "10", note: "" }],
    ["Croci ai cavi – 3X12 (lente)", { name: "Croci ai cavi", sets: 3, reps: "12", note: "(lente)" }],
    ["Curl 3x10 strette", { name: "Curl", sets: 3, reps: "10", note: "strette" }],
  ])("%s", (line, expected) => expect(one(line)).toEqual(expected));

  it("divide gli allenamenti dai titoli e torna uguale dopo il salvataggio", () => {
    const { workouts, error } = parseSheet("Giorno A:\nPanca 4x8, piano\nPlank 3x30s\n\nGiorno B\nSquat 4x6-8");
    expect(error).toBeUndefined();
    expect(workouts.map((w) => [w.name, w.exercises.length])).toEqual([["Giorno A", 2], ["Giorno B", 1]]);
    expect(parseSheet(sheetText(workouts))).toEqual({ workouts });
  });
  it("spiega cosa non torna", () => {
    expect(parseSheet(" \n").error).toContain("almeno un esercizio");
    expect(parseSheet("Giorno A\nPanca piana\nSquat 3x8").error).toContain("Giorno A");
    expect(parseSheet("Panca 40x8").error).toContain("le serie vanno da 1 a 10");
    expect(parseSheet("Panca 4x8\npanca 3x8").error).toContain("due volte");
    expect(parseSheet("A\nPanca 4x8\na\nSquat 3x8").error).toContain("stesso titolo");
  });
  it("una riga lunghissima non blocca il server", () => {
    const start = performance.now();
    parseSheet(`${"a ".repeat(5000)}!`);
    parseSheet(`a${" -".repeat(5000)}!`);
    parseSheet(`${"1x".repeat(5000)}!`);
    expect(performance.now() - start).toBeLessThan(1500);
  });
  it("quello che scrive l'AI si rilegge sempre", () => {
    const text = sheetFromAi([
      { name: "Giorno A\n3x10", exercises: [{ name: "Panca 3x8 piana", sets: 99, reps: "circa 8", note: "a\nb" }, { name: "Plank", sets: 0, reps: "30 secondi", note: "" }] },
      { name: "", exercises: [{ name: "Squat", sets: 3, reps: "boh", note: "" }] },
      { name: "Vuoto", exercises: [] },
    ]);
    const { workouts, error } = parseSheet(text);
    expect(error).toBeUndefined();
    expect(workouts.map((w) => w.exercises.map((e) => [e.sets, e.reps]))).toEqual([[[10, "8"], [1, "30 s"]], [[3, "10"]]]);
    expect(sheetFromAi([])).toBe("");
  });
});

describe("allenamenti e pesi", () => {
  const { workouts } = parseSheet("A\nPanca 3x8\nTrazioni 2xmax\nB\nSquat 3x5");
  it("si alternano, e dopo un salto tocca ancora a quello saltato", () => {
    expect(nextWorkout(workouts, null)!.name).toBe("A");
    expect(nextWorkout(workouts, "A")!.name).toBe("B");
    expect(nextWorkout(workouts, "B")!.name).toBe("A");
    expect(nextWorkout(workouts, "Vecchio")!.name).toBe("A");
    expect(nextWorkout(null, "A")).toBeNull();
  });
  it("per chiudere serve il 60% delle serie, senza scheda nessuna", () => {
    const log = startLog(workouts[0]!);
    expect(missingSets(null)).toBe(0);
    expect(missingSets(log)).toBe(3);
    log[0]!.done = [{ kg: 60, reps: 8 }, { kg: 60, reps: 8 }, { kg: 60, reps: 6 }];
    expect(missingSets(log)).toBe(0);
  });
  it("ricorda l'ultima volta e misura il miglioramento", () => {
    const ex = (kg: number, reps: number) => [{ name: "Panca", sets: 3, reps: "8", note: "", done: [{ kg, reps }, { kg: kg - 10, reps: 12 }] }];
    const past = [{ day: "2027-01-08", log: startLog(workouts[0]!) }, { day: "2027-01-06", log: ex(62.5, 6) }, { day: "2027-01-04", log: ex(60, 8) }];
    expect(lastTime("panca", past)[0]).toEqual({ kg: 62.5, reps: 6 });
    expect(gymProgress(past)).toEqual([{ name: "Panca", reps: "8", times: [{ day: "2027-01-06", best: { kg: 62.5, reps: 6 } }, { day: "2027-01-04", best: { kg: 60, reps: 8 } }] }]);
    expect(change({ kg: 60, reps: 8 }, { kg: 62.5, reps: 6 }, "8")).toBe("+2,5 kg");
    expect(change({ kg: 0, reps: 8 }, { kg: 0, reps: 7 }, "max")).toBe("−1 ripetizione");
    expect(setText({ kg: 0, reps: 40 }, "30 s")).toBe("40 s");
  });
});
