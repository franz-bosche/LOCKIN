import type { Metadata } from "next";
import Link from "next/link";
import { dropGymDay, setHobbyWeekly } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { ButtonLink, Page } from "@/components/ui";
import { addDays, formatDay, formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";
import { advise, dayName, hasWeek, statusOf, verdict, weekDetail, weekLabel, weekStatus, type Advice, type Status } from "@/lib/week";
import { loadWeeks } from "@/lib/week-db";

export const metadata: Metadata = { title: "La tua settimana" };

const STATUS: Record<Status, { word: string; mark: string; style: string }> = {
  regge: { word: "Regge", mark: "✓", style: "border-done text-done" },
  traballa: { word: "Traballa", mark: "~", style: "border-fg text-fg" },
  molla: { word: "Molla", mark: "×", style: "border-alarm text-alarm" },
  fermo: { word: "Fermo", mark: "·", style: "border-line text-soft" },
};

function Cut({ advice }: { advice: Advice }) {
  return (
    <section className="mt-12 border-t-2 border-line pt-8">
      <h2 className="heading">Dove tagliare</h2>
      <p className="mt-2 mb-5 max-w-[50ch]">{advice.text}</p>
      {advice.kind === "ore" && (
        <ActionButton action={setHobbyWeekly.bind(null, advice.id, advice.to)} confirm={`Tocca ancora: ${formatMinutes(advice.to)} a settimana`}>
          Porta {advice.name} a {formatMinutes(advice.to)}
        </ActionButton>
      )}
      {advice.kind === "giorno" && (
        <ActionButton action={dropGymDay.bind(null, advice.day)} confirm="Tocca ancora per toglierlo">
          Togli {dayName(advice.day)}
        </ActionButton>
      )}
      {advice.kind === "link" && <ButtonLink href={advice.href}>{advice.label}</ButtonLink>}
    </section>
  );
}

export default async function WeekPage() {
  const { user, profile, today } = await requireMember();
  const { week, current, areas, examAhead, reason } = await loadWeeks(user.id, today, profile.timeZone);
  const closed = hasWeek(areas);
  const hours = areas.map((a) => ({ id: a.id, name: a.name, minutes: closed ? a.weeks.at(-1)!.minutes : a.now }));
  const total = hours.reduce((n, h) => n + h.minutes, 0);
  const most = Math.max(1, ...hours.map((h) => h.minutes));

  return (
    <Page>
      <Link href="/oggi" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
        Torna a oggi
      </Link>
      <h1 className="title mt-2">La tua settimana</h1>
      {closed ? (
        <>
          <p className="mt-1 text-soft">{weekLabel(week).replace(/^d/, "D")}</p>
          <p className="mt-6 text-xl font-semibold">{verdict(areas)}</p>
          <ul className="mt-8">
            {areas.map((a) => {
              const s = STATUS[statusOf(a)];
              return (
                <li key={a.id} className="border-t-2 border-line py-5">
                  <div className="flex items-baseline justify-between gap-4">
                    <Link href={a.href} className="heading min-w-0 break-words underline underline-offset-4">
                      {a.name}
                    </Link>
                    <span className={`shrink-0 font-extrabold ${s.style}`}>{s.word}</span>
                  </div>
                  <p className="mt-1">{weekDetail(a, a.weeks.at(-1)!)}</p>
                  <ol className="mt-3 flex gap-1.5" aria-label={`${a.name}, ultime ${a.weeks.length} settimane`}>
                    {a.weeks.map((w, i) => {
                      const m = STATUS[i === a.weeks.length - 1 ? statusOf(a) : weekStatus(a.kind, w)];
                      const label = `Settimana ${weekLabel(w.week)}: ${m.word.toLowerCase()}`;
                      return (
                        <li key={w.week} title={label} aria-label={label} className={`flex size-9 items-center justify-center border-2 bg-slab font-extrabold ${m.style}`}>
                          <span aria-hidden="true">{m.mark}</span>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              );
            })}
          </ul>
          <p className="text-base text-soft">Le ultime quattro settimane, la più recente a destra.</p>
          <Cut advice={advise(areas, { examAhead, reason })} />
        </>
      ) : (
        <p className="mt-6 max-w-[50ch]">Il primo riepilogo arriva {formatDay(addDays(current, 7))}: cosa hai retto, cosa hai mollato e cosa conviene tagliare.</p>
      )}

      <section className="mt-12 border-t-2 border-line pt-8">
        <h2 className="heading">{closed ? "Dove sono andate le ore" : "Le ore di questa settimana"}</h2>
        <p className="mt-1 text-soft">{total ? `${formatMinutes(total)} di timer in tutto.` : "Ancora nessun minuto di timer."}</p>
        {total > 0 && (
          <ul className="mt-4 space-y-3">
            {hours.map((h) => (
              <li key={h.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-semibold break-words">{h.name}</span>
                  <span className="shrink-0 text-soft">{formatMinutes(h.minutes)}</span>
                </div>
                <div className="mt-1 h-3 w-full border border-line bg-slab" aria-hidden="true">
                  <div className="h-full bg-done" style={{ width: `${Math.round((h.minutes / most) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
