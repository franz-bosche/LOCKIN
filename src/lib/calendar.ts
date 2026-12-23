import { formatMinutes, localDateTimeToUtc, type Day } from "./time";

export type CalendarTask = {
  day: Day;
  kind: "studio" | "ripasso";
  title: string;
  minutes: number;
  part: number;
  parts: number;
};

export type CalendarInput = {
  examId: string;
  examName: string;
  mainTime: string;
  timeZone: string;
  tasks: CalendarTask[];
  now?: Date;
};

const pad2 = (n: number) => String(n).padStart(2, "0");

export function formatIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** Escape RFC 5545: rimuove caratteri di controllo non ammessi ed evita che virgole, punto e virgola, backslash o a capo iniettino campi ICS. */
export function escapeIcsText(value: string): string {
  return value
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,");
}

/** Spezza una riga ICS a 75 byte UTF-8 senza mai dividere a metà un carattere multi-byte (es. lettere accentate). */
export function foldIcsLine(line: string, limit = 75): string {
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    const max = chunks.length === 0 ? limit : limit - 1; // Le righe successive hanno uno spazio iniziale di 1 byte.
    if (bytes + chBytes > max && current.length > 0) {
      chunks.push(current);
      current = ch;
      bytes = chBytes;
    } else {
      current += ch;
      bytes += chBytes;
    }
  }
  if (current.length > 0 || chunks.length === 0) chunks.push(current);
  return chunks.map((c, i) => (i === 0 ? c : ` ${c}`)).join("\r\n");
}

const taskLine = (t: CalendarTask) =>
  `${t.kind === "ripasso" ? "Ripassa: " : ""}${t.title}${t.parts > 1 ? ` (parte ${t.part} di ${t.parts})` : ""} (${formatMinutes(t.minutes)})`;

/** Genera un file .ics RFC 5545 con un evento per giorno (orario principale dell'utente convertito in UTC). */
export function buildExamIcs({ examId, examName, mainTime, timeZone, tasks, now = new Date() }: CalendarInput): string {
  const stamp = formatIcsUtc(now);
  const safeId = examId.replace(/[^a-zA-Z0-9_-]/g, "");
  const byDay = new Map<Day, CalendarTask[]>();
  for (const t of tasks) {
    const list = byDay.get(t.day);
    if (list) list.push(t);
    else byDay.set(t.day, [t]);
  }
  const days = [...byDay.keys()].sort((a, b) => a.localeCompare(b));

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lock In//Piano di studio//IT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const day of days) {
    const items = byDay.get(day)!;
    const totalMinutes = Math.max(15, items.reduce((sum, t) => sum + t.minutes, 0));
    const start = localDateTimeToUtc(day, mainTime, timeZone);
    const end = new Date(start.getTime() + totalMinutes * 60_000);
    const description = items.map(taskLine).join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${safeId}-${day}@lockin`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsUtc(start)}`,
      `DTEND:${formatIcsUtc(end)}`,
      `SUMMARY:${escapeIcsText(`Lock In: ${examName}`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.map((l) => foldIcsLine(l)).join("\r\n")}\r\n`;
}

/** Header Content-Disposition sicuro anche con accenti, apostrofi, emoji, virgolette o caratteri di controllo. */
export function icsContentDisposition(examName: string): string {
  const clean = examName.replace(/[\x00-\x1f\x7f"]/g, " ").trim() || "piano";
  const trimmed = Array.from(clean).slice(0, 60).join("").trim() || "piano";
  const ascii =
    trimmed
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "piano";
  const utf8 = encodeURIComponent(`lockin-${trimmed}.ics`).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="lockin-${ascii}.ics"; filename*=UTF-8''${utf8}`;
}
