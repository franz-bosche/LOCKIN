import Link from "next/link";
import type { StudyOverview } from "@/lib/study";
import { formatDay, formatMinutes, type Day } from "@/lib/time";

const CODES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const SEGMENTS = [
  "bg-done text-on-action",
  "bg-fg text-on-action",
  "bg-slab text-fg border-r-2 border-fg",
  "bg-line text-fg",
  "bg-slab text-done border-r-2 border-done",
] as const;

const BADGES = [
  "bg-done text-on-action border-done",
  "bg-fg text-on-action border-fg",
  "bg-slab text-fg border-fg",
  "bg-line text-fg border-soft",
  "bg-slab text-done border-done",
] as const;

/** Si arriva all'ultimo esame, ma con uno molto lontano l'elenco non deve diventare infinito. */
const MAX_DAYS = 28;

export function examCode(index: number): string {
  return CODES[index] ?? String(index + 1);
}

/** Frase sintetica su oggi basata sui minuti in programma per ciascun esame. */
export function todayHeadline(exams: Pick<StudyOverview["exams"][number], "name" | "todayMinutes">[]): string {
  const active = exams.filter((e) => e.todayMinutes > 0);
  if (active.length === 0) return "Oggi niente in programma";
  if (active.length === 1) return `Oggi solo ${active[0]!.name}`;
  return `Oggi: ${active.map((e) => `${formatMinutes(e.todayMinutes)} ${e.name}`).join(", ")}`;
}

export function Overview({ overview, today }: { overview: StudyOverview; today: Day }) {
  if (overview.exams.length < 2) return null;

  const examMeta = new Map(
    overview.exams.map((e, i) => [
      e.id,
      {
        ...e,
        code: examCode(i),
        segment: SEGMENTS[i % SEGMENTS.length]!,
        badge: BADGES[i % BADGES.length]!,
      },
    ]),
  );

  const shown = overview.days.slice(0, MAX_DAYS);
  const maxMinutes = Math.max(
    60,
    ...shown.map((d) => d.parts.reduce((sum, p) => sum + p.minutes, 0)),
  );

  return (
    <section aria-label="Visione d'insieme" className="mt-12 border-t-2 border-line pt-8">
      <h2 className="heading">{todayHeadline(overview.exams)}</h2>

      <ul className="mt-4 space-y-3">
        {overview.exams.map((e) => {
          const meta = examMeta.get(e.id)!;
          return (
            <li key={e.id} className="border-2 border-line bg-slab p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-baseline gap-2">
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center border-2 text-xs font-extrabold ${meta.badge}`}
                  >
                    {meta.code}
                  </span>
                  <Link href={`/esami/${e.id}`} className="min-w-0 break-words text-lg leading-snug font-bold underline underline-offset-4">
                    {e.name}
                  </Link>
                </div>
                <span className="shrink-0 text-sm text-soft">
                  {e.daysLeft === 0 ? "Oggi" : e.daysLeft === 1 ? "1 giorno" : `${e.daysLeft} giorni`}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-soft">
                {e.todayMinutes > 0 ? `Oggi ${formatMinutes(e.todayMinutes)}` : "Oggi 0 min"}
                {e.focusFrom && e.focusFrom > today && ` · Da ${formatDay(e.focusFrom)} solo questo`}
              </p>
              {e.missingMinutes >= 30 && (
                <p className="mt-1 text-sm font-semibold text-alarm">Mancano {formatMinutes(e.missingMinutes)}</p>
              )}
            </li>
          );
        })}
      </ul>

      {shown.length > 0 && (
        // Chiuso: gli impegni di oggi devono restare vicini.
        <details className="mt-4">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Come si dividono i giorni</summary>
          <ol className="mt-3 space-y-2" aria-label="Giorni e esami">
            {shown.map((d) => {
              const total = d.parts.reduce((sum, p) => sum + p.minutes, 0);
              const focusMeta = d.focus ? examMeta.get(d.focus) : null;
              const dateLong = d.day === today ? "Oggi" : formatDay(d.day, { weekday: "long", day: "numeric", month: "long" });
              const dateShort = d.day === today ? "Oggi" : formatDay(d.day, { weekday: "short", day: "numeric" });
              const srParts = d.parts
                .filter((p) => p.minutes > 0)
                .map((p) => `${formatMinutes(p.minutes)} ${examMeta.get(p.examId)?.name ?? ""}`)
                .join(", ");
              const srLabel = focusMeta
                ? `${dateLong}: giorno riservato a ${focusMeta.name}${total > 0 ? `, ${srParts}` : ""}`
                : total > 0
                  ? `${dateLong}: ${srParts}`
                  : `${dateLong}: libero`;

              return (
                <li key={d.day} className="flex items-center gap-2" aria-label={srLabel}>
                  <span aria-hidden="true" className={`w-14 shrink-0 truncate text-xs ${d.day === today ? "font-bold text-fg" : "text-soft"}`}>
                    {dateShort}
                  </span>
                  <div
                    aria-hidden="true"
                    className={`flex h-6 min-w-0 flex-1 overflow-hidden bg-slab ${focusMeta ? "border-2 border-fg" : "border border-line"}`}
                  >
                    {d.parts
                      .filter((p) => p.minutes > 0)
                      .map((p) => {
                        const meta = examMeta.get(p.examId);
                        if (!meta) return null;
                        const pct = (p.minutes / maxMinutes) * 100;
                        return (
                          <div
                            key={p.examId}
                            style={{ width: `${pct.toFixed(2)}%` }}
                            className={`flex h-full items-center justify-center overflow-hidden text-[11px] leading-none font-extrabold ${meta.segment}`}
                          >
                            {meta.code}
                          </div>
                        );
                      })}
                  </div>
                  <span aria-hidden="true" className={`w-14 shrink-0 text-right text-xs ${focusMeta ? "font-bold text-fg" : "text-soft"}`}>
                    {focusMeta ? `Solo ${focusMeta.code}` : total > 0 ? formatMinutes(total) : "—"}
                  </span>
                </li>
              );
            })}
          </ol>
        </details>
      )}
    </section>
  );
}
