import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatMinutes, isDay, localNow, weekday } from "@/lib/time";

describe("tempo", () => {
  it("usa il giorno locale, non quello UTC", () => {
    expect(localNow(new Date("2026-12-22T23:30:00Z"), "Europe/Rome")).toEqual({ day: "2026-12-23", minutes: 30 });
    expect(localNow(new Date("2026-07-01T22:30:00Z"), "Europe/Rome")).toEqual({ day: "2026-07-02", minutes: 30 });
  });
  it("non salta né ripete giorni al cambio dell'ora", () => {
    expect(addDays("2027-03-27", 1)).toBe("2027-03-28");
    expect(addDays("2027-03-28", 1)).toBe("2027-03-29");
    expect(daysBetween("2027-03-01", "2027-04-01")).toBe(31);
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
  });
  it("conta la settimana da lunedì", () => {
    expect(weekday("2026-12-21")).toBe(0);
    expect(weekday("2026-12-27")).toBe(6);
  });
  it("rifiuta date inesistenti", () => {
    expect(isDay("2027-02-30")).toBe(false);
    expect(isDay("2027-2-3")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
  });
  it("scrive le durate", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(95)).toBe("1 h 35 min");
  });
});
