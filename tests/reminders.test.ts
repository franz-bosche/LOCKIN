import { describe, expect, it } from "vitest";
import { reminderFor, type Moment } from "@/lib/notify/reminders";

const at = (h: number, m: number, over: Partial<Moment> = {}): Moment => ({
  day: "2027-01-05",
  minutes: h * 60 + m,
  mainTime: "15:00",
  paused: false,
  open: [{ title: "Grafi" }],
  startedToday: false,
  skippedYesterday: false,
  examToday: null,
  ...over,
});
const kind = (m: Moment) => reminderFor(m)?.key.split(":")[0] ?? null;

describe("reminderFor", () => {
  it("avvisa prima, in ritardo e la sera", () => {
    expect(kind(at(14, 20))).toBeNull();
    expect(kind(at(14, 30))).toBe("prima");
    expect(kind(at(15, 5))).toBeNull();
    expect(kind(at(15, 30))).toBe("ritardo");
    expect(kind(at(18, 0))).toBeNull();
    expect(kind(at(21, 0))).toBe("sera");
  });
  it("ogni finestra dura almeno 30 minuti, il ritardo massimo del controllo", () => {
    for (const k of ["prima", "ritardo", "sera", "salto"]) {
      const n = Array.from({ length: 1440 }, (_, i) => kind(at(0, i, { skippedYesterday: true }))).filter((x) => x === k).length;
      expect(n, k).toBeGreaterThanOrEqual(30);
    }
  });
  it("tace se hai iniziato, finito, sei in pausa o è notte", () => {
    expect(kind(at(15, 30, { startedToday: true }))).toBeNull();
    expect(kind(at(21, 0, { open: [] }))).toBeNull();
    expect(kind(at(21, 0, { paused: true }))).toBeNull();
    expect(kind(at(23, 30))).toBeNull();
    expect(kind(at(5, 0, { mainTime: "05:30" }))).toBeNull();
  });
  it("il giorno dell'esame incoraggia e basta", () => {
    expect(kind(at(8, 0, { examToday: "Algoritmi", skippedYesterday: true }))).toBe("esame");
  });
});
