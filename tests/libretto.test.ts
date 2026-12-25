import { describe, expect, it } from "vitest";
import { formatAverage, parseResult, RESULTS, resultLabel, resultValue, summarize } from "@/lib/libretto";

const exam = (value: string, cfu: number) => ({ ...parseResult(value)!, cfu });

describe("esito", () => {
  it("legge ogni scelta del modulo e la riscrive uguale", () => {
    for (const r of RESULTS) expect(resultValue(parseResult(r.value)!)).toBe(r.value);
    expect(RESULTS).toHaveLength(15);
  });

  it("rifiuta i voti che non esistono", () => {
    for (const v of ["", "17", "31", "30l", "18.5", "abc"]) expect(parseResult(v)).toBeNull();
  });

  it("scrive voto, lode e idoneità", () => {
    expect(["28", "30", "30L", "ID"].map((v) => resultLabel(parseResult(v)!))).toEqual(["28/30", "30/30", "30 e lode", "Idoneità"]);
  });
});

describe("media", () => {
  it("pesa i voti sui CFU", () => {
    const s = summarize([exam("30", 12), exam("24", 6)]);
    expect(s).toMatchObject({ count: 2, cfu: 18, weighted: 28, mean: 27 });
    expect(s.degree).toBeCloseTo(102.67, 2);
  });

  it("la lode vale 30, l'idoneità dà solo CFU", () => {
    expect(summarize([exam("30L", 6), exam("ID", 3)])).toMatchObject({ count: 2, cfu: 9, weighted: 30, mean: 30, degree: 110 });
  });

  it("senza voti non inventa una media", () => {
    expect(summarize([])).toEqual({ count: 0, cfu: 0, weighted: null, mean: null, degree: null });
    expect(summarize([exam("ID", 3)])).toMatchObject({ cfu: 3, weighted: null, degree: null });
    expect(formatAverage(null)).toBe("–");
    expect(formatAverage(27.456)).toBe("27,46");
  });
});
