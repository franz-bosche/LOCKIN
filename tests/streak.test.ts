import { describe, expect, it } from "vitest";
import { closeDays, EARLY_CARRIED, requiredSeconds, sortTasks, type OpenTask } from "@/lib/streak";

const task = (over: Partial<OpenTask> = {}): OpenTask => ({
  id: "a",
  day: "2027-01-04",
  status: "da_fare",
  suspendedOn: null,
  carried: 0,
  examDate: "2027-02-01",
  ...over,
});
const base = { from: "2027-01-04", today: "2027-01-05", pauses: [], streak: 5, best: 7 };

describe("closeDays", () => {
  it("allunga la serie se è tutto fatto", () => {
    const r = closeDays({ ...base, tasks: [task({ status: "fatto" })] });
    expect(r).toMatchObject({ streak: 6, best: 7, changed: [] });
    expect(r.results[0]!.outcome).toBe("tenuto");
  });

  it("azzera la serie e riporta a domani ciò che manca", () => {
    const r = closeDays({ ...base, tasks: [task({ status: "fatto" }), task({ id: "b" })] });
    expect(r.streak).toBe(0);
    expect(r.best).toBe(7);
    expect(r.results[0]).toMatchObject({ outcome: "saltato", streakBefore: 5, open: 1 });
    expect(r.changed).toEqual([task({ id: "b", day: "2027-01-05", carried: 1 })]);
  });

  it("conta ogni giorno di assenza, una volta sola", () => {
    const r = closeDays({ ...base, today: "2027-01-07", tasks: [task()] });
    expect(r.results.map((d) => d.outcome)).toEqual(["saltato", "saltato", "saltato"]);
    expect(r.changed[0]).toMatchObject({ day: "2027-01-07", carried: 3 });
    expect(closeDays({ ...base, from: "2027-01-05", tasks: r.changed }).results).toEqual([]);
  });

  it("un giorno vuoto non cambia la serie", () => {
    expect(closeDays({ ...base, tasks: [task({ day: "2027-01-09" })] })).toMatchObject({ streak: 5, changed: [] });
  });

  it("in pausa sposta gli impegni senza penalità", () => {
    const r = closeDays({ ...base, pauses: [{ from: "2027-01-04", to: "2027-01-04" }], tasks: [task()] });
    expect(r.streak).toBe(5);
    expect(r.changed[0]).toMatchObject({ day: "2027-01-05", carried: 0 });
  });

  it("se l'AI non ha risposto quel giorno non è un salto, il giorno dopo sì", () => {
    const suspended = task({ status: "sospeso", suspendedOn: "2027-01-04" });
    const r = closeDays({ ...base, today: "2027-01-06", tasks: [suspended] });
    expect(r.results.map((d) => d.outcome)).toEqual(["tenuto", "saltato"]);
  });

  it("chiude come perso ciò che arriva al giorno dell'esame", () => {
    const r = closeDays({ ...base, tasks: [task({ examDate: "2027-01-05" })] });
    expect(r.changed[0]!.status).toBe("perso");
  });

  it("impegno fatto + anticipato aperto tiene la serie e riporta l'anticipato a domani con carried 0", () => {
    const r = closeDays({ ...base, tasks: [task({ status: "fatto" }), task({ id: "b", carried: EARLY_CARRIED })] });
    expect(r.streak).toBe(6);
    expect(r.results[0]).toMatchObject({ outcome: "tenuto", open: 0 });
    expect(r.changed).toEqual([task({ id: "b", day: "2027-01-05", carried: 0 })]);
  });

  it("solo anticipato aperto non dà tenuto e non allunga la serie", () => {
    const r = closeDays({ ...base, tasks: [task({ id: "b", carried: EARLY_CARRIED })] });
    expect(r.streak).toBe(5);
    expect(r.results[0]).toMatchObject({ outcome: "vuoto", open: 0 });
    expect(r.changed).toEqual([task({ id: "b", day: "2027-01-05", carried: 0 })]);
  });

  it("un anticipato non finito torna normale il giorno dopo e se saltato azzera la serie", () => {
    const r = closeDays({ ...base, today: "2027-01-06", tasks: [task({ status: "fatto" }), task({ id: "b", carried: EARLY_CARRIED })] });
    expect(r.results.map((d) => d.outcome)).toEqual(["tenuto", "saltato"]);
    expect(r.streak).toBe(0);
    expect(r.changed).toEqual([task({ id: "b", day: "2027-01-06", carried: 1 })]);
  });
});

it("mette per primi i recuperi, poi l'esame più vicino", () => {
  const t = (id: string, carried: number, examDate: string, sort: number) => ({ id, carried, examDate, sort });
  expect(
    sortTasks([t("c", 0, "2027-03-01", 0), t("b", 0, "2027-02-01", 5), t("a", 2, "2027-03-01", 9)]).map((x) => x.id),
  ).toEqual(["a", "b", "c"]);
});

it("chiede il 60% del tempo, al massimo 10 minuti se si riprova", () => {
  expect(requiredSeconds(60, false)).toBe(2160);
  expect(requiredSeconds(60, true)).toBe(600);
  expect(requiredSeconds(10, true)).toBe(360);
});
