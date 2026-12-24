import { addDays, formatDay, formatMinutes, type Day } from "./time";

/** Una settimana finita di un ambito. `due` è quanto era previsto: 0 vuol dire niente da fare. */
export type AreaWeek = { week: Day; kept: number; due: number; minutes: number };
export type AreaReport = {
  kind: "studio" | "palestra" | "hobby";
  id: string;
  name: string;
  href: string;
  /** Dalla più vecchia alla più recente. L'ultima è quella del riepilogo. */
  weeks: AreaWeek[];
  /** Minuti della settimana in corso. */
  now: number;
  /** Traguardo raggiunto nella settimana del riepilogo. */
  reached?: boolean;
  /** Hobby: minuti chiesti a settimana adesso. */
  weekly?: number;
  /** Palestra: giorni fissi di adesso, e quanti salti per giorno della settimana (0 = lunedì). */
  days?: number[];
  skips?: number[];
};
export type Status = "regge" | "traballa" | "molla" | "fermo";
export type SkipReason = "voglia" | "tempo" | "difficile" | "male";

const ratio = (w: AreaWeek) => (w.due ? w.kept / w.due : null);
const last = (a: AreaReport) => a.weeks.at(-1)!;

/** Un hobby regge solo con tutte le sue ore: è la stessa regola della serie. */
export function weekStatus(kind: AreaReport["kind"], w: AreaWeek): Status {
  const r = ratio(w);
  if (r === null) return "fermo";
  if (r >= (kind === "hobby" ? 1 : 0.8)) return "regge";
  return r >= 0.5 ? "traballa" : "molla";
}
export const statusOf = (a: AreaReport): Status => (a.reached ? "regge" : weekStatus(a.kind, last(a)));

/** Male per due settimane previste di fila: una sola può essere un caso. */
function slipping(a: AreaReport) {
  const [now, before] = a.weeks.filter((w) => w.due).reverse();
  return now === last(a) && Boolean(before) && [now!, before!].every((w) => weekStatus(a.kind, w) !== "regge");
}

export const hasWeek = (areas: AreaReport[]) => areas.some((a) => a.reached || last(a).due > 0);

const plain = (a: AreaReport) => (a.kind === "studio" ? "lo studio" : a.kind === "palestra" ? "la palestra" : a.name);
const join = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`);

/** Il giudizio in una riga: usato nella pagina, in Oggi e nell'avviso del lunedì. */
export function verdict(areas: AreaReport[]) {
  const by = (s: Status) => join(areas.filter((a) => statusOf(a) === s).map(plain));
  const parts = [
    by("regge") && `Hai retto ${by("regge")}.`,
    by("traballa") && `Hai tenuto a metà ${by("traballa")}.`,
    by("molla") && `Hai mollato ${by("molla")}.`,
  ];
  return parts.filter(Boolean).join(" ") || "Nessun impegno previsto.";
}

export type Advice =
  | { kind: "niente"; text: string }
  | { kind: "ore"; id: string; name: string; to: number; text: string }
  | { kind: "giorno"; day: number; text: string }
  | { kind: "link"; href: string; label: string; text: string };

const DAYS = ["il lunedì", "il martedì", "il mercoledì", "il giovedì", "il venerdì", "il sabato", "la domenica"];
export const dayName = (d: number) => DAYS[d]!;

const STUDY_ADVICE: Record<SkipReason, string> = {
  tempo: "Il motivo che dai più spesso è il tempo. Metti le ore che hai davvero: il piano si rifà e ti dice subito se bastano per l'esame.",
  voglia: "Il motivo che dai più spesso è la voglia. Prova un altro orario: quello di adesso non lo rispetti.",
  difficile: "Il motivo che dai più spesso è che è difficile. Non tagliare le ore: fatti spiegare l'argomento dalla tua AI prima di aprire il timer.",
  male: "Il motivo che dai più spesso è che stavi male. Non c'è niente da tagliare: la prossima volta metti la pausa, così la serie resta.",
};

/** Un taglio alla volta, deciso con regole fisse. Prima dell'esame viene lo studio: si toglie dagli hobby. */
export function advise(areas: AreaReport[], opts: { examAhead: boolean; reason: SkipReason | null }): Advice {
  const study = areas.find((a) => a.kind === "studio");
  const hobbies = areas.filter((a) => a.kind === "hobby" && !a.reached);
  if (study && opts.examAhead && opts.reason !== "male" && (statusOf(study) === "molla" || slipping(study))) {
    const top = hobbies.filter((h) => h.weekly! > 60 && last(h).minutes > 0).sort((a, b) => last(b).minutes - last(a).minutes)[0];
    if (top)
      return {
        kind: "ore",
        id: top.id,
        name: top.name,
        to: 60,
        text: `Hai dato ${formatMinutes(last(top).minutes)} a ${top.name} mentre saltavi lo studio, e c'è un esame da dare. Fino ad allora tienilo a un'ora a settimana.`,
      };
  }

  // Il taglio porta l'impegno a quello che fai davvero, non a zero.
  const cuts = areas.filter((a) => a.kind !== "studio" && !a.reached && slipping(a)).sort((a, b) => ratio(last(a))! - ratio(last(b))!);
  for (const a of cuts) {
    const due = a.weeks.filter((w) => w.due).slice(-2);
    if (a.kind === "hobby") {
      const real = Math.max(30, Math.ceil(due.reduce((n, w) => n + w.minutes, 0) / due.length / 30) * 30);
      if (real < a.weekly!)
        return { kind: "ore", id: a.id, name: a.name, to: real, text: `A ${a.name} chiedi ${formatMinutes(a.weekly!)} a settimana e da due settimane non ci arrivi. Scendi a ${formatMinutes(real)} e chiudile.` };
    } else {
      const done = Math.ceil(due.reduce((n, w) => n + w.kept, 0) / due.length);
      const worst = [...a.days!].sort((x, y) => a.skips![y]! - a.skips![x]!)[0]!;
      if (a.days!.length > 1 && done < a.days!.length && a.skips![worst]! > 0)
        return { kind: "giorno", day: worst, text: `Ti alleni meno di quanto hai deciso, e il giorno che salti di più è ${dayName(worst)}. Toglilo e tieni gli altri.` };
      if (a.days!.length === 1) return { kind: "link", href: "/palestra", label: "Cambia giorno", text: `Hai un solo allenamento a settimana e non lo tieni. ${dayName(a.days![0]!).replace(/^./, (c) => c.toUpperCase())} non funziona: scegline un altro.` };
    }
  }

  if (study && slipping(study) && opts.reason)
    return opts.reason === "male"
      ? { kind: "niente", text: STUDY_ADVICE.male }
      : opts.reason === "difficile"
        ? { kind: "link", href: "/esami", label: "Vai agli argomenti", text: STUDY_ADVICE.difficile }
        : { kind: "link", href: "/impostazioni", label: "Cambia ore e orario", text: STUDY_ADVICE[opts.reason] };
  if (study && slipping(study)) return { kind: "link", href: "/impostazioni", label: "Cambia ore e orario", text: "Da due settimane salti giorni di studio. Metti ore e orario che puoi tenere anche nella settimana peggiore." };

  if (areas.some((a) => ["molla", "traballa"].includes(statusOf(a)))) return { kind: "niente", text: "Per ora niente. Una settimana storta può capitare: se si ripete, ti dico cosa togliere." };
  return { kind: "niente", text: "Niente. Quello che hai preso lo reggi." };
}

/** "dal 14 al 20 dicembre", o con due mesi se la settimana sta a cavallo. */
export function weekLabel(week: Day) {
  const end = addDays(week, 6);
  const same = week.slice(0, 7) === end.slice(0, 7);
  return `dal ${formatDay(week, same ? { day: "numeric" } : { day: "numeric", month: "long" })} al ${formatDay(end, { day: "numeric", month: "long" })}`;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export function weekDetail(a: Pick<AreaReport, "kind" | "reached">, w: AreaWeek) {
  if (a.reached) return "Traguardo raggiunto.";
  if (!w.due) return "Niente di previsto.";
  if (a.kind === "hobby") return `${formatMinutes(w.minutes)} su ${formatMinutes(w.due)}.`;
  const missed = w.due - w.kept;
  const kept = a.kind === "studio" ? many(w.kept, "giorno tenuto", "giorni tenuti") : many(w.kept, "allenamento fatto", "allenamenti fatti");
  return `${kept}${missed ? `, ${missed} ${missed === 1 ? "saltato" : "saltati"}` : ""}.`;
}
