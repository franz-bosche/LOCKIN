import { formatDay, parseTime, type Day } from "../time";

export type Moment = {
  day: Day;
  /** Minuti dalla mezzanotte locale. */
  minutes: number;
  mainTime: string;
  paused: boolean;
  open: { title: string }[];
  startedToday: boolean;
  skippedYesterday: boolean;
  examToday: string | null;
};
export type Reminder = { key: string; title: string; body: string; url: string; email: boolean };

const LEAD = 35;
const LATE_FROM = 20;
const LATE_TO = 120;
const EVENING = 21 * 60;
const MORNING = 8 * 60;
const QUIET = 23 * 60;

/** Testi già scritti: arrivano anche se l'AI è scollegata e non consumano richieste. Duri con le scuse, mai con la persona. */
const COPY = {
  before: ["Tra mezz'ora si comincia. Chiudi quello che stai facendo.", "Tra mezz'ora sei al tavolo. Prepara gli appunti adesso.", "Mezz'ora. Poi telefono via e timer acceso."],
  late: ["L'orario l'hai scelto tu. È passato.", "Dovevi aver già iniziato. Ogni minuto lo ripaghi stasera.", "Il timer è fermo a zero. Aprilo."],
  evening: ["La giornata sta finendo e questo è ancora aperto.", "Se non lo chiudi adesso, domani ne hai due.", "Stasera lo fai, o domani riparti da zero."],
  skipped: ["Ieri hai saltato. La serie è a zero e l'arretrato è il primo di oggi.", "Ieri non hai chiuso. Oggi parti da lì, prima di tutto il resto."],
} as const;

const pick = (lines: readonly string[], day: Day) => lines[Number(day.slice(-2)) % lines.length]!;

/** Al massimo un avviso per volta. Il controllo gira ogni 15 minuti e può tardare, quindi ogni finestra è larga. */
export function reminderFor(m: Moment): Reminder | null {
  if (m.minutes < 7 * 60 || m.minutes >= QUIET) return null;
  if (m.examToday && m.minutes < 12 * 60) {
    return { key: `esame:${m.day}`, title: `Oggi ${m.examToday}`, body: "Il lavoro è fatto. Vai e prenditelo.", url: "/oggi", email: false };
  }
  const first = m.open[0];
  if (m.paused || !first) return null;

  const main = parseTime(m.mainTime);
  if (!m.startedToday && m.minutes >= main - LEAD && m.minutes < main) {
    return { key: `prima:${m.day}`, title: `${m.mainTime}: ${first.title}`, body: pick(COPY.before, m.day), url: "/oggi", email: false };
  }
  if (!m.startedToday && m.minutes >= main + LATE_FROM && m.minutes < main + LATE_TO) {
    return { key: `ritardo:${m.day}`, title: "Non hai iniziato", body: `${pick(COPY.late, m.day)} ${first.title}.`, url: "/oggi", email: false };
  }
  if (m.minutes >= EVENING) {
    const n = m.open.length;
    return {
      key: `sera:${m.day}`,
      title: n === 1 ? `Manca ancora: ${first.title}` : `Mancano ancora ${n} impegni`,
      body: pick(COPY.evening, m.day),
      url: "/oggi",
      email: true,
    };
  }
  if (m.skippedYesterday && m.minutes >= MORNING && m.minutes < 14 * 60) {
    return { key: `salto:${m.day}`, title: "Ieri hai saltato", body: pick(COPY.skipped, m.day), url: "/oggi", email: true };
  }
  return null;
}

export const reminderSubject = (r: Reminder, day: Day) => `${r.title} (${formatDay(day, { day: "numeric", month: "long" })})`;
