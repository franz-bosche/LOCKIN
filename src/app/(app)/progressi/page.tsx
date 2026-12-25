import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Page } from "@/components/ui";
import type { CalendarState } from "@/lib/progress";
import { progressFor } from "@/lib/study";
import { formatDay, formatMinutes, weekday } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Progressi" };

const WEEKDAYS = ["L", "M", "M", "G", "V", "S", "D"];

const CELL: Record<CalendarState, { mark: string; label: string; style: string }> = {
  tenuto: { mark: "✓", label: "tenuto", style: "border-done bg-slab text-done font-extrabold" },
  saltato: { mark: "×", label: "saltato", style: "border-alarm bg-slab text-alarm font-extrabold" },
  pausa: { mark: "=", label: "pausa", style: "border-soft bg-slab text-soft font-bold" },
  oggi: { mark: "•", label: "oggi, in corso", style: "border-fg bg-slab text-fg font-extrabold" },
  vuoto: { mark: "·", label: "nessun impegno", style: "border-line text-soft" },
  nessuno: { mark: "·", label: "nessun dato", style: "border-line text-soft" },
};

export default async function ProgressPage() {
  const { user, profile, today } = await requireMember();
  const { calendar, weekly, exams: all } = await progressFor(user.id, today, profile.timeZone);
  // Gli esami scritti a mano nel libretto non hanno argomenti da misurare.
  const exams = all.filter((e) => e.totalTopics > 0 || e.date >= today);

  const leadingBlanks = calendar.length ? weekday(calendar[0]!.day) : 0;
  const maxWeekMinutes = Math.max(60, ...weekly.map((w) => w.minutes));
  const totalMinutes = weekly.reduce((sum, w) => sum + w.minutes, 0);

  return (
    <Page>
      <Link href="/oggi" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
        Torna a oggi
      </Link>
      <h1 className="title mt-2">Progressi</h1>

      <section className="mt-8 grid grid-cols-2 gap-3" aria-label="Serie">
        <div className="border-2 border-line bg-slab p-4">
          <p className="text-base text-soft">Serie attuale</p>
          <p className="mt-1 text-3xl font-extrabold">
            {profile.streak} {profile.streak === 1 ? "giorno" : "giorni"}
          </p>
        </div>
        <div className="border-2 border-line bg-slab p-4">
          <p className="text-base text-soft">Record</p>
          <p className="mt-1 text-3xl font-extrabold">
            {profile.best} {profile.best === 1 ? "giorno" : "giorni"}
          </p>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="heading">Ultimi 60 giorni</h2>
        <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-sm text-soft" aria-hidden="true">
          {WEEKDAYS.map((d, i) => (
            <span key={i} className="font-semibold">
              {d}
            </span>
          ))}
        </div>
        <ol className="mt-1.5 grid grid-cols-7 gap-1.5" aria-label="Calendario degli ultimi 60 giorni">
          {Array.from({ length: leadingBlanks }, (_, i) => (
            <li key={`blank-${i}`} aria-hidden="true" />
          ))}
          {calendar.map((c) => {
            const meta = CELL[c.state];
            const dateText = formatDay(c.day, { day: "numeric", month: "long" });
            return (
              <li
                key={c.day}
                title={`${dateText}: ${meta.label}`}
                aria-label={`${dateText}: ${meta.label}`}
                className={`flex aspect-square items-center justify-center border-2 text-base leading-none ${meta.style}`}
              >
                <span aria-hidden="true">{meta.mark}</span>
              </li>
            );
          })}
        </ol>
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-soft">
          <li>
            <span className="font-extrabold text-done" aria-hidden="true">
              ✓
            </span>{" "}
            Tenuto
          </li>
          <li>
            <span className="font-extrabold text-alarm" aria-hidden="true">
              ×
            </span>{" "}
            Saltato
          </li>
          <li>
            <span className="font-bold text-soft" aria-hidden="true">
              =
            </span>{" "}
            Pausa
          </li>
          <li>
            <span className="font-extrabold text-fg" aria-hidden="true">
              •
            </span>{" "}
            Oggi
          </li>
          <li>
            <span aria-hidden="true">·</span> Nessun impegno o nessun dato
          </li>
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="heading">Ore studiate</h2>
        <p className="mt-1 text-soft">
          {totalMinutes > 0 ? `${formatMinutes(totalMinutes)} nelle ultime ${weekly.length} settimane.` : "Nessuna sessione registrata nelle ultime settimane."}
        </p>
        <ul className="mt-4 space-y-3">
          {weekly.map((w) => {
            const pct = Math.min(100, Math.round((w.minutes / maxWeekMinutes) * 100));
            const label = `Dal ${formatDay(w.weekStart, { day: "numeric", month: "short" })}`;
            return (
              <li key={w.weekStart}>
                <div className="flex items-baseline justify-between gap-2 text-base">
                  <span className="font-semibold">{label}</span>
                  <span className="text-soft">{formatMinutes(w.minutes)}</span>
                </div>
                <div className="mt-1 h-3 w-full border border-line bg-slab" aria-hidden="true">
                  <div className="h-full bg-done" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="heading">Argomenti per esame</h2>
        {exams.length === 0 ? (
          <div className="mt-4">
            <p className="text-soft">Nessun esame ancora. Aggiungine uno per iniziare a misurare il lavoro.</p>
            <ButtonLink href="/esami/nuovo" className="mt-4">
              Aggiungi un esame
            </ButtonLink>
          </div>
        ) : (
          <ul className="mt-4 space-y-4">
            {exams.map((e) => {
              const pct = e.totalTopics > 0 ? Math.round((e.closedTopics / e.totalTopics) * 100) : 0;
              return (
                <li key={e.id} className="border-t-2 border-line pt-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/esami/${e.id}`} className="min-w-0 text-lg font-semibold underline underline-offset-4">
                      {e.name}
                    </Link>
                    <span className="shrink-0 text-base text-soft">
                      {e.closedTopics} / {e.totalTopics}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-soft">
                    Esame il {formatDay(e.date, { day: "numeric", month: "long" })}
                    {e.totalTopics > 0 ? ` · ${pct}% chiuso` : " · piano non ancora creato"}
                    {e.knownTopics > 0 ? ` · ${e.knownTopics} ${e.knownTopics === 1 ? "lo sai già" : "li sai già"}` : ""}
                  </p>
                  <div
                    role="progressbar"
                    aria-label={`${e.name}: ${e.closedTopics} argomenti chiusi su ${e.totalTopics}`}
                    aria-valuenow={e.closedTopics}
                    aria-valuemin={0}
                    aria-valuemax={e.totalTopics}
                    className="mt-2 h-3 w-full border border-line bg-slab"
                  >
                    <div className="h-full bg-done" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Page>
  );
}
