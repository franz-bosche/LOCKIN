import { describe, expect, it } from "vitest";
import { advise, hasWeek, statusOf, verdict, weekDetail, weekLabel, type AreaReport } from "@/lib/week";

const weeks = (...list: [kept: number, due: number, minutes?: number][]) => list.map(([kept, due, minutes = 0], i) => ({ week: `2027-01-${String(4 + 7 * i).padStart(2, "0")}`, kept, due, minutes }));
const study = (...w: [number, number, number?][]): AreaReport => ({ kind: "studio", id: "studio", name: "Studio", href: "/", now: 0, weeks: weeks(...w) });
const gym = (days: number[], skips: number[], ...w: [number, number, number?][]): AreaReport => ({ kind: "palestra", id: "palestra", name: "Palestra", href: "/", now: 0, weeks: weeks(...w), days, skips });
const hobby = (name: string, weekly: number, ...w: [number, number][]): AreaReport => ({ kind: "hobby", id: name, name, href: "/", now: 0, weekly, weeks: weeks(...w.map(([m, due]) => [Math.min(m, due), due, m] as [number, number, number])) });
const no = { examAhead: false, reason: null };

describe("giudizio", () => {
  it("regge, traballa, molla o fermo", () => {
    expect([study([5, 6]), study([3, 6]), study([2, 6]), study([0, 0])].map(statusOf)).toEqual(["regge", "traballa", "molla", "fermo"]);
    // Gli hobby seguono la serie: o tutte le ore, o niente.
    expect(statusOf(hobby("Chitarra", 180, [170, 180]))).toBe("traballa");
    expect(statusOf(hobby("Chitarra", 180, [200, 180]))).toBe("regge");
    expect(verdict([study([6, 6]), gym([0], [], [2, 2]), hobby("Chitarra", 180, [0, 180])])).toBe("Hai retto lo studio e la palestra. Hai mollato Chitarra.");
    expect(hasWeek([study([4, 4], [0, 0])])).toBe(false);
  });
  it("scrive i dettagli e le date", () => {
    expect(weekDetail({ kind: "studio" }, weeks([1, 3])[0]!)).toBe("1 giorno tenuto, 2 saltati.");
    expect(weekDetail({ kind: "palestra" }, weeks([3, 3])[0]!)).toBe("3 allenamenti fatti.");
    expect(weekDetail({ kind: "hobby" }, weeks([90, 180, 90])[0]!)).toBe("1 h 30 min su 3 h.");
    expect(weekLabel("2026-12-14")).toBe("dal 14 al 20 dicembre");
    expect(weekLabel("2026-12-28")).toBe("dal 28 dicembre al 3 gennaio");
  });
});

describe("dove tagliare", () => {
  it("una settimana storta non basta", () => {
    expect(advise([hobby("Chitarra", 180, [180, 180], [0, 180])], no)).toMatchObject({ kind: "niente", text: expect.stringContaining("si ripete") });
    expect(advise([study([6, 6])], no).text).toContain("lo reggi");
  });
  it("porta l'hobby a quello che fa davvero, e poi smette di chiederlo", () => {
    expect(advise([hobby("Chitarra", 300, [100, 300], [70, 300])], no)).toMatchObject({ kind: "ore", id: "Chitarra", to: 90 });
    expect(advise([hobby("Chitarra", 90, [100, 300], [70, 300])], no).kind).toBe("niente");
  });
  it("toglie il giorno di palestra che salta di più, mai l'ultimo", () => {
    expect(advise([gym([0, 2, 4], [1, 0, 3, 0, 0, 0, 0], [1, 3], [2, 3])], no)).toMatchObject({ kind: "giorno", day: 2 });
    expect(advise([gym([0, 4], [1, 0, 3, 0, 0, 0, 0], [1, 3], [2, 3])], no).kind).toBe("niente");
    expect(advise([gym([2], [0, 0, 2, 0, 0, 0, 0], [0, 1], [0, 1])], no)).toMatchObject({ kind: "link", href: "/palestra" });
  });
  it("sotto esame prima si toglie dagli hobby", () => {
    const areas = [study([6, 6], [1, 6]), hobby("Chitarra", 180, [200, 180], [240, 180])];
    expect(advise(areas, { examAhead: true, reason: null })).toMatchObject({ kind: "ore", id: "Chitarra", to: 60 });
    expect(advise(areas, no).kind).toBe("niente");
    expect(advise(areas, { examAhead: true, reason: "male" }).kind).toBe("niente");
  });
  it("lo studio che non regge segue il motivo detto", () => {
    const areas = [study([1, 6], [2, 6])];
    expect(advise(areas, { examAhead: true, reason: "tempo" })).toMatchObject({ kind: "link", href: "/impostazioni" });
    expect(advise(areas, { examAhead: true, reason: "difficile" })).toMatchObject({ kind: "link", href: "/esami" });
  });
});
