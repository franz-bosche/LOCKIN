import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatDay, formatMinutes, isDay, localDateTimeToUtc, localNow, weekday } from "@/lib/time";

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
  it("formatta le date in italiano con opzioni diverse", () => {
    expect(formatDay("2027-01-05")).toBe("martedì 5 gennaio");
    expect(formatDay("2027-01-05", { day: "numeric", month: "long", year: "numeric" })).toBe("5 gennaio 2027");
    expect(formatDay("2027-01-05", { weekday: "short", day: "numeric" })).toBe("mar 5");
    expect(formatDay("2027-01-05")).toBe("martedì 5 gennaio");
  });
  it("converte giorno e orario locale in UTC gestendo inverno, estate, cambio d'ora, fusi a ovest e orari inesistenti", () => {
    // Roma inverno (UTC+1) ed estate (UTC+2)
    expect(localDateTimeToUtc("2027-01-15", "15:00", "Europe/Rome").toISOString()).toBe("2027-01-15T14:00:00.000Z");
    expect(localDateTimeToUtc("2027-07-15", "15:00", "Europe/Rome").toISOString()).toBe("2027-07-15T13:00:00.000Z");
    // A cavallo del cambio d'ora (28 marzo 2027)
    expect(localDateTimeToUtc("2027-03-27", "15:00", "Europe/Rome").toISOString()).toBe("2027-03-27T14:00:00.000Z");
    expect(localDateTimeToUtc("2027-03-28", "15:00", "Europe/Rome").toISOString()).toBe("2027-03-28T13:00:00.000Z");
    // Fuso a ovest (New York: UTC-5 inverno, UTC-4 estate)
    expect(localDateTimeToUtc("2027-01-15", "15:00", "America/New_York").toISOString()).toBe("2027-01-15T20:00:00.000Z");
    expect(localDateTimeToUtc("2027-07-15", "15:00", "America/New_York").toISOString()).toBe("2027-07-15T19:00:00.000Z");
    // Orario inesistente nella notte del cambio d'ora (02:30 a Roma il 28 marzo 2027 -> salta in avanti alle 03:30 CEST = 01:30Z)
    expect(localDateTimeToUtc("2027-03-28", "02:30", "Europe/Rome").toISOString()).toBe("2027-03-28T01:30:00.000Z");
  });
});
