import { describe, expect, it } from "vitest";
import { areaToday, closeArea, nextAreaDay, nextFree, shortMinutes, shortSets } from "@/lib/areas";

// 2027-01-04 è lunedì. Allenamenti lunedì, mercoledì, venerdì.
const base = { days: [0, 2, 4], openFrom: "2027-01-04", recoverOn: null, streak: 3, best: 4 };
const close = (today: string, done: string[] = [], more = {}) => closeArea({ ...base, today, done, pauses: [], ...more });

describe("ambiti a giorni fissi", () => {
  it("gli allenamenti fatti fanno salire la serie e il riposo non la tocca", () => {
    expect(close("2027-01-08", ["2027-01-04", "2027-01-06"])).toEqual({ streak: 5, best: 5, recoverOn: null, missed: [], openFrom: "2027-01-08" });
  });
  it("un salto azzera la serie e slitta al primo giorno libero", () => {
    expect(close("2027-01-05")).toMatchObject({ streak: 0, best: 4, recoverOn: "2027-01-05", missed: ["2027-01-04"] });
  });
  it("saltato anche il recupero, slitta ancora senza finire su un giorno già occupato", () => {
    expect(close("2027-01-06")).toMatchObject({ recoverOn: "2027-01-07", missed: ["2027-01-04", "2027-01-05"] });
  });
  it("fatto il recupero, la serie riparte e non resta arretrato", () => {
    expect(close("2027-01-06", ["2027-01-05"])).toMatchObject({ streak: 1, recoverOn: null });
  });
  it("dopo un'assenza lunga l'arretrato è uno solo, mai nel passato", () => {
    const r = close("2027-02-01");
    expect(r.streak).toBe(0);
    expect(r.recoverOn! >= "2027-02-01").toBe(true);
  });
  it("in pausa niente salti: la serie resta e il recupero si sposta", () => {
    const pauses = [{ from: "2027-01-04", to: "2027-01-08" }];
    expect(close("2027-01-09", [], { pauses })).toMatchObject({ streak: 3, missed: [], recoverOn: null });
    expect(close("2027-01-06", [], { openFrom: "2027-01-05", recoverOn: "2027-01-05", pauses })).toMatchObject({ streak: 3, recoverOn: "2027-01-07" });
  });
  it("senza giorni liberi non c'è recupero", () => expect(nextFree("2027-01-04", [0, 1, 2, 3, 4, 5, 6])).toBeNull());
  it("dice cosa tocca oggi e quando è il prossimo", () => {
    expect(areaToday(base, "2027-01-04")).toBe("previsto");
    expect(areaToday(base, "2027-01-05")).toBe("riposo");
    expect(areaToday({ ...base, recoverOn: "2027-01-05" }, "2027-01-05")).toBe("recupero");
    expect(areaToday({ ...base, openFrom: "2027-01-05" }, "2027-01-04")).toBe("facoltativo");
    expect(nextAreaDay(base, "2027-01-08")).toBe("2027-01-11");
    expect(nextAreaDay({ ...base, recoverOn: "2027-01-09" }, "2027-01-08")).toBe("2027-01-09");
  });
});

describe("sotto esame", () => {
  it("si accorcia senza sparire e senza mai allungarsi", () => {
    expect([90, 60, 45, 30, 20].map(shortMinutes)).toEqual([55, 35, 25, 20, 20]);
    expect(shortSets([{ sets: 4 }, { sets: 3 }, { sets: 1 }])).toEqual([{ sets: 3 }, { sets: 2 }, { sets: 1 }]);
  });
});
