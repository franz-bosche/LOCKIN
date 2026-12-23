import { describe, expect, it } from "vitest";
import { balanceExams } from "@/lib/balance";

const today = "2026-12-23";
const weekly = [240, 240, 240, 240, 240, 240, 120];
const a = { id: "a", date: "2027-01-08", work: 2280, review: 760 };
const b = { id: "b", date: "2027-01-12", work: 2280, review: 760 };

describe("balanceExams", () => {
  it("riserva gli ultimi giorni all'esame più vicino, poi tutto al successivo", () => {
    const days = balanceExams([b, a], today, weekly);
    for (const d of ["2027-01-05", "2027-01-06", "2027-01-07"]) expect(days.get(d)).toEqual({ focus: "a", shares: { a: 1 } });
    for (const d of ["2027-01-08", "2027-01-11"]) expect(days.get(d)).toEqual({ focus: "b", shares: { b: 1 } });
    const shared = days.get("2027-01-04")!;
    expect(shared.focus).toBeNull();
    expect(shared.shares.a! + shared.shares.b!).toBeCloseTo(1);
    expect(shared.shares.b!).toBeGreaterThan(0.4);
    expect(days.has("2027-01-12")).toBe(false);
  });

  it("chi ha l'esame molto dopo cede le ore ma non resta a secco", () => {
    const { shares } = balanceExams([a, { ...b, date: "2027-02-20" }], today, weekly).get("2026-12-28")!;
    expect(shares.a).toBeCloseTo(0.8);
    expect(shares.b).toBeCloseTo(0.2);
  });

  it("un esame leggero non si prende più giorni di quelli che servono", () => {
    const days = balanceExams([{ ...a, work: 60, review: 30 }, b], today, weekly);
    expect([...days].filter(([, d]) => d.focus === "a").map(([d]) => d)).toEqual(["2027-01-07"]);
  });

  it("due esami lo stesso giorno si dividono anche gli ultimi giorni", () => {
    const days = balanceExams([a, { ...b, date: a.date }], today, weekly);
    expect([...days.values()].every((d) => d.focus === null && Math.abs(d.shares.a! - 0.5) < 0.01)).toBe(true);
  });

  it("salta i giorni senza ore e regge un solo esame o nessuno", () => {
    const days = balanceExams([a, b], today, [240, 240, 0, 240, 240, 240, 120]); // mercoledì libero: il 6
    expect([...days].filter(([, d]) => d.focus === "a").map(([d]) => d).sort()).toEqual(["2027-01-04", "2027-01-05", "2027-01-07"]);
    expect([...balanceExams([a], today, weekly).values()].every((d) => d.focus === "a")).toBe(true);
    expect(balanceExams([], today, weekly).size).toBe(0);
  });
});
