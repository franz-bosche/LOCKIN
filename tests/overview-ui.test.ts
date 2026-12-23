import { describe, expect, it } from "vitest";
import { examCode, todayHeadline } from "@/components/overview";

describe("overview helpers", () => {
  it("formatta la frase su oggi per 0, 1 o più esami con minuti oggi", () => {
    expect(todayHeadline([{ name: "Analisi", todayMinutes: 0 }, { name: "Fisica", todayMinutes: 0 }])).toBe("Oggi nessuno in programma");
    expect(todayHeadline([{ name: "Analisi", todayMinutes: 120 }, { name: "Fisica", todayMinutes: 0 }])).toBe("Oggi solo Analisi");
    expect(todayHeadline([{ name: "Analisi", todayMinutes: 120 }, { name: "Fisica", todayMinutes: 90 }])).toBe("Oggi: 2 h Analisi, 1 h 30 min Fisica");
  });

  it("assegna codici testuali distinti agli esami", () => {
    expect(examCode(0)).toBe("A");
    expect(examCode(1)).toBe("B");
    expect(examCode(2)).toBe("C");
  });
});
