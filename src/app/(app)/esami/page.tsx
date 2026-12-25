import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Page } from "@/components/ui";
import { cardStatsByExam, dueCardCount, examSummaries } from "@/lib/study";
import { daysBetween, formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Esami" };

export default async function Exams() {
  const { user, today } = await requireMember();
  const [rows, cards, cardStats] = await Promise.all([
    examSummaries(user.id),
    dueCardCount(user.id, today),
    cardStatsByExam(user.id, today),
  ]);
  const ahead = rows.filter((r) => r.date >= today).reverse();
  const past = rows.filter((r) => r.date < today);

  const list = (items: typeof rows) => (
    <ul>
      {items.map((e) => (
        <li key={e.id} className="border-t-2 border-line">
          <Link href={`/esami/${e.id}`} className="grid grid-cols-[1fr_auto] items-end gap-4 py-5">
            <span>
              <span className="heading block">{e.name}</span>
              <span className="text-soft">
                {formatDay(e.date, { day: "numeric", month: "long", year: "numeric" })}. {e.total ? `${e.done} ${e.done === 1 ? "impegno chiuso" : "impegni chiusi"} su ${e.total}` : "Manca il piano"}
              </span>
            </span>
            {e.date >= today && (() => {
              const d = daysBetween(today, e.date);
              return (
                <span className="text-5xl leading-none font-extrabold tabular-nums [font-stretch:70%]" aria-label={`${d} ${d === 1 ? "giorno" : "giorni"}`}>
                  {d}
                </span>
              );
            })()}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <Page>
      <h1 className="title mb-8">Esami</h1>
      {ahead.length ? list(ahead) : <p className="mb-6 text-soft">Non hai esami in programma.</p>}
      <ButtonLink href="/esami/nuovo" className="mt-6">
        Aggiungi un esame
      </ButtonLink>
      {(rows.length > 0 || cards > 0) && (
        <section aria-labelledby="ripasso" className="mt-14">
          <h2 id="ripasso" className="heading">
            Ripasso
          </h2>
          {cards > 0 ? (
            <>
              <p className="mt-2 mb-5 text-soft">Le carte degli esami in programma, nei giorni in cui stai per dimenticarle.</p>
              <ButtonLink href="/ripasso" kind="secondary">
                {cards === 1 ? "Ripassa una carta" : `Ripassa ${cards} carte`}
              </ButtonLink>
            </>
          ) : (
            <p className="mt-2 text-soft">Nessuna carta da ripassare oggi.</p>
          )}
          {cardStats.length > 0 && (
            <ul className="mt-4">
              {cardStats.map((s) => (
                <li key={s.examId} className="border-t-2 border-line">
                  <Link
                    href={s.due > 0 ? `/ripasso?esame=${s.examId}` : `/ripasso?esame=${s.examId}&extra=1`}
                    className="flex min-h-11 items-baseline justify-between gap-4 py-3"
                  >
                    <span className="min-w-0 font-semibold">{s.examName}</span>
                    <span className="shrink-0 text-base text-soft">
                      {s.due > 0
                        ? s.due === 1
                          ? "1 carta da ripassare"
                          : `${s.due} carte da ripassare`
                        : `Ripasso extra (${s.ready})`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {past.length > 0 && (
        <section className="mt-14 text-soft">
          <h2 className="heading mb-3">Già dati</h2>
          {list(past)}
        </section>
      )}
    </Page>
  );
}
