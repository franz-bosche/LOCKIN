import { EXAM_WINDOW } from "./areas";
import { addDays, weekday, type Day } from "./time";

/** Una tappa del traguardo. `minutes` è una stima e può mancare. */
export type Stage = { title: string; minutes: number | null; doneOn: Day | null };
export const MAX_STAGES = 30;
/** Il tempo minimo di timer su una tappa prima di poterla chiudere. */
export const STAGE_MINUTES = 10;
const SHORT = 0.6;

export const monday = (day: Day) => addDays(day, -weekday(day));

export type Week = { weekly: number; /** Primo giorno che conta. */ from: Day; pauses: { from: Day; to: Day }[]; exams: Day[] };

/** Quanti minuti servono in una settimana: meno se è iniziata a metà, se c'è stata una pausa o se un esame è vicino. */
export function weekTarget(start: Day, w: Week) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => d >= w.from && !w.pauses.some((p) => p.from <= d && d <= p.to));
  const near = nearExam(start, w.exams);
  return Math.round((w.weekly * (days.length / 7) * (near ? SHORT : 1)) / 5) * 5;
}
export const nearExam = (start: Day, exams: Day[]) => exams.some((e) => e >= start && addDays(e, -EXAM_WINDOW) <= addDays(start, 6));

/** Chiude le settimane finite. La serie conta le settimane tenute; una settimana senza minuti richiesti non la tocca. */
export function closeWeeks(input: Week & { streak: number; best: number; today: Day; done: { day: Day; seconds: number }[] }) {
  let { streak, best } = input;
  const current = monday(input.today);
  const weeks: { week: Day; target: number; minutes: number }[] = [];
  for (let week = monday(input.from); week < current; week = addDays(week, 7)) {
    const target = weekTarget(week, input);
    if (!target) continue;
    const seconds = input.done.filter((s) => monday(s.day) === week).reduce((n, s) => n + s.seconds, 0);
    weeks.push({ week, target, minutes: Math.floor(seconds / 60) });
    if (seconds >= target * 60) best = Math.max(best, ++streak);
    else streak = 0;
  }
  return { streak, best, openFrom: input.from > current ? input.from : current, weeks };
}

const LENGTH = /^(.*?\S)[\s,:(–-]+(\d{1,3}(?:[.,]\d{1,2})?)\s*(h|ore|ora|min|minuti)\)?\.?$/i;

/** Una tappa per riga, con la stima in fondo se c'è: "Suonare tre accordi senza fermarsi, 4 h". */
export function parseStages(text: string): { stages: Stage[]; error?: string } {
  const stages: Stage[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*(?:[•*#-]+|\d{1,2}[.)])\s*/, "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!line) continue;
    const m = LENGTH.exec(line);
    const minutes = m ? Math.round(Number(m[2]!.replace(",", ".")) * (/^m/i.test(m[3]!) ? 1 : 60)) : null;
    stages.push({ title: (m ? m[1]!.replace(/[\s,:(–-]+$/, "") : line).slice(0, 140), minutes: minutes || null, doneOn: null });
  }
  if (!stages.length) return { stages, error: "Scrivi almeno una tappa." };
  if (stages.length > MAX_STAGES) return { stages, error: `Al massimo ${MAX_STAGES} tappe.` };
  const titles = stages.map((s) => s.title.toLowerCase());
  const twice = titles.findIndex((t, i) => titles.indexOf(t) < i);
  if (twice >= 0) return { stages, error: `"${stages[twice]!.title}" compare due volte.` };
  return { stages };
}

const hours = (min: number) => (min % 60 ? `${min} min` : `${min / 60} h`);
export const stagesText = (stages: Pick<Stage, "title" | "minutes">[]) => stages.map((s) => `${s.title}${s.minutes ? `, ${hours(s.minutes)}` : ""}`).join("\n");

/** Le tappe dell'AI passano dalla stessa lettura di quelle scritte a mano. */
export function stagesFromAi(stages: { title: string; hours: number }[]) {
  const seen = new Set<string>();
  return stagesText(
    stages
      .map((s) => ({ title: s.title.replace(/\s+/g, " ").trim().slice(0, 140), minutes: Math.min(200, Math.max(1, Math.round(s.hours) || 1)) * 60 }))
      .filter((s) => s.title && !seen.has(s.title.toLowerCase()) && seen.add(s.title.toLowerCase()))
      .slice(0, MAX_STAGES),
  );
}

export const currentStage = (stages: Stage[] | null) => stages?.find((s) => !s.doneOn) ?? null;

/** Quando si finisce di questo passo, e quanto servirebbe a settimana per stare nella scadenza. Null se manca una stima. */
export function forecast(stages: Stage[] | null, spentOnCurrent: number, weekly: number, today: Day, deadline: Day | null) {
  const left = (stages ?? []).filter((s) => !s.doneOn);
  if (!left.length || left.some((s) => !s.minutes)) return null;
  const minutes = Math.max(STAGE_MINUTES, left.reduce((n, s) => n + s.minutes!, 0) - Math.min(spentOnCurrent, left[0]!.minutes!));
  const end = addDays(today, Math.ceil((minutes / weekly) * 7));
  if (!deadline || end <= deadline) return { end, needed: null };
  const days = Math.max(1, (Date.parse(deadline) - Date.parse(today)) / 86_400_000);
  return { end, needed: Math.ceil(((minutes / days) * 7) / 30) * 30 };
}
