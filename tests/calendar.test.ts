import { describe, expect, it } from "vitest";
import { buildExamIcs, escapeIcsText, foldIcsLine, icsContentDisposition } from "@/lib/calendar";

describe("calendar .ics", () => {
  it("fa escape di virgole, punti e virgola, backslash e a capo senza iniettare campi", () => {
    expect(escapeIcsText("A, B; C\\D\nSUMMARY:Finto")).toBe("A\\, B\\; C\\\\D\\nSUMMARY:Finto");
  });

  it("spezza le righe a massimo 75 byte UTF-8 senza rompere le lettere accentate", () => {
    const long = `DESCRIPTION:${"àèìòù".repeat(25)}`;
    const folded = foldIcsLine(long);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
      expect(line.includes("\uFFFD")).toBe(false);
    }
    // Unfolding ricostruisce esattamente la stringa originale.
    expect(folded.replace(/\r\n /g, "")).toBe(long);
  });

  it("genera CRLF, UTC con ora legale, UID stabile, DTSTAMP, Ripassa e parte X di Y", () => {
    const ics = buildExamIcs({
      examId: "ex-1",
      examName: "Analisi; Parte 1, 2",
      mainTime: "15:00",
      timeZone: "Europe/Rome",
      now: new Date("2027-03-20T10:00:00Z"),
      tasks: [
        { day: "2027-03-27", kind: "studio", title: "Limiti", minutes: 45, part: 1, parts: 2 },
        { day: "2027-03-27", kind: "ripasso", title: "Derivate", minutes: 30, part: 1, parts: 1 },
        { day: "2027-03-28", kind: "studio", title: "Integrali", minutes: 60, part: 1, parts: 1 },
      ],
    });

    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("UID:ex-1-2027-03-27@lockin");
    expect(unfolded).toContain("UID:ex-1-2027-03-28@lockin");
    expect(unfolded).toContain("DTSTAMP:20270320T100000Z");
    // 27 marzo (inverno, UTC+1): 15:00 -> 14:00Z, durata 75 min -> 15:15Z
    expect(unfolded).toContain("DTSTART:20270327T140000Z");
    expect(unfolded).toContain("DTEND:20270327T151500Z");
    // 28 marzo (estate, UTC+2): 15:00 -> 13:00Z, durata 60 min -> 14:00Z
    expect(unfolded).toContain("DTSTART:20270328T130000Z");
    expect(unfolded).toContain("DTEND:20270328T140000Z");
    expect(unfolded).toContain("SUMMARY:Lock In: Analisi\\; Parte 1\\, 2");
    expect(unfolded).toContain("Limiti (parte 1 di 2) (45 min)\\nRipassa: Derivate (30 min)");
  });

  it("gestisce un piano vuoto senza eventi", () => {
    const ics = buildExamIcs({
      examId: "ex-empty",
      examName: "Vuoto",
      mainTime: "15:00",
      timeZone: "Europe/Rome",
      now: new Date("2027-03-20T10:00:00Z"),
      tasks: [],
    });
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics).not.toContain("BEGIN:VEVENT");
  });

  it("genera Content-Disposition sicuro con accenti, virgolette e a capo", () => {
    const header = icsContentDisposition('Probabilità & "Statistica"\nEvil');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).toContain('filename="lockin-probabilita-statistica-evil.ics"');
    expect(header).toContain("filename*=UTF-8''");
  });
});
