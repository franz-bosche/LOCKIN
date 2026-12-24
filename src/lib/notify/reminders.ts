import { formatDay, formatMinutes, parseTime, weekday, type Day } from "../time";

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
  /** L'allenamento di oggi, se previsto e non ancora chiuso. */
  gym: { title: string; time: string; started: boolean } | null;
  /** L'allenamento saltato ieri e quando si recupera. */
  gymSkipped: { recoverOn: Day | null } | null;
  /** Hobby che questa settimana non hanno ancora le loro ore, con i minuti che mancano. */
  hobbies: { name: string; missing: number }[];
  /** Il lunedì, il giudizio sulla settimana appena chiusa. */
  recap: string | null;
};
export type Reminder = { key: string; title: string; body: string; url: string; email: boolean };

const LEAD = 35;
const LATE_FROM = 20;
const LATE_TO = 120;
const EVENING = 21 * 60;
const MORNING = 8 * 60;
const QUIET = 23 * 60;
export const RECAP_FROM = 9 * 60;
export const RECAP_TO = 13 * 60;

/** Testi già scritti: arrivano anche se l'AI è scollegata e non consumano richieste. Duri con le scuse, mai con la persona. */
const COPY = {
  before: ["Tra mezz'ora si comincia. Chiudi quello che stai facendo.", "Tra mezz'ora sei al tavolo. Prepara gli appunti adesso.", "Mezz'ora. Poi telefono via e timer acceso."],
  late: ["L'orario l'hai scelto tu. È passato.", "Dovevi aver già iniziato. Ogni minuto lo ripaghi stasera.", "Il timer è fermo a zero. Aprilo."],
  evening: ["La giornata sta finendo e questo è ancora aperto.", "Se non lo chiudi adesso, domani ne hai due.", "Stasera lo fai, o domani riparti da zero."],
  skipped: ["Ieri hai saltato. La serie è a zero e l'arretrato è il primo di oggi.", "Ieri non hai chiuso. Oggi parti da lì, prima di tutto il resto."],
  gymBefore: ["Tra mezz'ora ci si allena. Prepara la borsa adesso.", "Mezz'ora e si parte. Finisci qui e muoviti.", "Tra mezz'ora sei in palestra. Niente trattative."],
  gymLate: ["L'orario l'hai scelto tu. È passato.", "Il timer dell'allenamento è fermo a zero. Aprilo.", "Anche corto, ma si fa. Vai."],
  gymEvening: ["La giornata sta finendo e l'allenamento è ancora lì.", "Se salti stasera, la serie riparte da zero.", "C'è ancora tempo per farlo. Per poco."],
} as const;

const pick = (lines: readonly string[], day: Day) => lines[Number(day.slice(-2)) % lines.length]!;

/**
 * Gli avvisi adatti a questo momento, dal più importante: prima lo studio, poi la palestra. Se ne manda uno per volta.
 * Il controllo gira ogni 15 minuti e può tardare, quindi ogni finestra è larga.
 */
export function remindersFor(m: Moment): Reminder[] {
  if (m.minutes < 7 * 60 || m.minutes >= QUIET) return [];
  if (m.examToday && m.minutes < 12 * 60) {
    return [{ key: `esame:${m.day}`, title: `Oggi ${m.examToday}`, body: "Il lavoro è fatto. Vai e prenditelo.", url: "/oggi", email: false }];
  }
  if (m.paused) return [];

  const out: Reminder[] = [];
  const push = (key: string, title: string, body: string, email = false) => out.push({ key: `${key}:${m.day}`, title, body, url: "/oggi", email });
  const phase = (time: string) => {
    const at = parseTime(time);
    if (m.minutes >= at - LEAD && m.minutes < at) return "prima";
    return m.minutes >= at + LATE_FROM && m.minutes < at + LATE_TO ? "ritardo" : null;
  };

  const first = m.open[0];
  const study = first && !m.startedToday ? phase(m.mainTime) : null;
  if (study === "prima") push("prima", `${m.mainTime}: ${first!.title}`, pick(COPY.before, m.day));
  if (study === "ritardo") push("ritardo", "Non hai iniziato", `${pick(COPY.late, m.day)} ${first!.title}.`);

  const gym = m.gym && !m.gym.started ? phase(m.gym.time) : null;
  if (gym === "prima") push("palestra-prima", `${m.gym!.time}: ${m.gym!.title}`, pick(COPY.gymBefore, m.day));
  if (gym === "ritardo") push("palestra-ritardo", "Non ti stai allenando", pick(COPY.gymLate, m.day));

  if (m.minutes >= EVENING) {
    // Quello che ha già un avviso suo in questo momento, o un orario ancora da venire, qui non si ripete.
    const left = [...(study ? [] : m.open), ...(m.gym && !gym && m.minutes >= parseTime(m.gym.time) + LATE_FROM ? [m.gym] : [])];
    if (left.length) push("sera", left.length === 1 ? `Manca ancora: ${left[0]!.title}` : `Mancano ancora ${left.length} impegni`, pick(!study && m.open.length ? COPY.evening : COPY.gymEvening, m.day), true);
  } else if (m.minutes >= MORNING && m.minutes < 14 * 60) {
    if (m.skippedYesterday && first && !study) push("salto", "Ieri hai saltato", pick(COPY.skipped, m.day), true);
    if (m.gymSkipped && !gym) {
      const { recoverOn } = m.gymSkipped;
      const when = recoverOn ? ` Lo recuperi ${recoverOn === m.day ? "oggi" : formatDay(recoverOn)}.` : "";
      push("palestra-salto", "Ieri niente allenamento", `La serie è a zero.${when}`);
    }
  }
  // Le ore degli hobby si contano a settimana: un richiamo il venerdì, quando c'è ancora il weekend, e l'ultimo la domenica.
  const wd = weekday(m.day);
  if (m.hobbies.length && !m.examToday && ((wd === 4 && m.minutes >= 17 * 60 && m.minutes < 20 * 60) || (wd === 6 && m.minutes >= 10 * 60 && m.minutes < 13 * 60))) {
    const list = m.hobbies.map((h) => `${h.name}, ${formatMinutes(h.missing)}`).join("; ");
    push("hobby", wd === 4 ? "Mancano ore da chiudere entro domenica" : "Ultimo giorno per tenere la serie", `${list}.`);
  }
  if (m.recap && wd === 0 && m.minutes >= RECAP_FROM && m.minutes < RECAP_TO)
    out.push({ key: `settimana:${m.day}`, title: "Com'è andata la settimana", body: m.recap, url: "/settimana", email: false });
  return out;
}

export const reminderSubject = (r: Reminder, day: Day) => `${r.title} (${formatDay(day, { day: "numeric", month: "long" })})`;
