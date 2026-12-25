import type { Metadata } from "next";
import Link from "next/link";
import { Review } from "@/components/review";
import { ButtonLink, Page } from "@/components/ui";
import { cardStatsByExam, dueCards, upcomingExams } from "@/lib/study";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Ripasso" };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ esame?: string; extra?: string }>;
}) {
  const [{ esame, extra: extraParam }, { user, today }] = await Promise.all([searchParams, requireMember()]);
  const [exams, stats] = await Promise.all([upcomingExams(user.id, today), cardStatsByExam(user.id, today)]);

  const selected = esame ? exams.find((e) => e.id === esame) : undefined;
  const examId = selected?.id;
  const extra = Boolean(examId && extraParam === "1");
  const cards = await dueCards(user.id, today, { examId, extra });

  const statsByExam = new Map(stats.map((s) => [s.examId, s]));
  const totalDue = stats.reduce((sum, s) => sum + s.due, 0);
  const selectedStats = examId ? statsByExam.get(examId) : undefined;

  return (
    <Page>
      {exams.length > 0 && (
        <nav aria-label="Filtra per esame" className="mb-8 flex flex-wrap gap-2">
          <Link
            href="/ripasso"
            aria-current={!examId ? "page" : undefined}
            className={`inline-flex min-h-11 items-center border-2 px-3 py-1.5 text-base font-semibold ${!examId ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}
          >
            Tutti{totalDue > 0 ? ` (${totalDue})` : ""}
          </Link>
          {exams.map((e) => {
            const st = statsByExam.get(e.id);
            const active = examId === e.id;
            return (
              <Link
                key={e.id}
                href={`/ripasso?esame=${e.id}`}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-2 px-3 py-1.5 text-base font-semibold ${active ? "border-fg bg-fg text-bg" : "border-line text-fg"}`}
              >
                {e.name}
                {st && st.due > 0 ? ` (${st.due})` : ""}
              </Link>
            );
          })}
        </nav>
      )}

      {extra && selected && (
        <p className="mb-6 border-l-4 border-fg pl-3 text-base text-soft">
          Ripasso extra prima dell&apos;esame per <strong className="text-fg">{selected.name}</strong>: include anche le carte non ancora scadute, senza azzerare i progressi.
        </p>
      )}

      {cards.length ? (
        <>
          <Review
            key={`${examId ?? "all"}-${extra ? "extra" : "due"}-${cards[0]!.id}`}
            cards={cards}
            examId={examId}
            examName={selected?.name}
            extra={extra}
          />
          {selected && !extra && selectedStats && selectedStats.ready > cards.length && (
            <p className="mt-10 border-t-2 border-line pt-4 text-soft">
              Vuoi rivedere anche le carte non ancora scadute?{" "}
              <Link href={`/ripasso?esame=${selected.id}&extra=1`} className="font-semibold text-fg underline underline-offset-4">
                Ripasso extra ({selectedStats.ready} carte)
              </Link>
            </p>
          )}
        </>
      ) : selected ? (
        <>
          <h1 className="title mb-4">Niente da ripassare per {selected.name}</h1>
          {!extra && selectedStats && selectedStats.ready > 0 ? (
            <>
              <p className="mb-8 max-w-[44ch] text-soft">
                Non ci sono carte scadute oggi, ma ne hai {selectedStats.ready} {selectedStats.ready === 1 ? "pronta" : "pronte"} per questo esame. Puoi ripassarle in anticipo prima dell&apos;appello.
              </p>
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={`/ripasso?esame=${selected.id}&extra=1`}>
                  Ripasso extra ({selectedStats.ready} {selectedStats.ready === 1 ? "carta" : "carte"})
                </ButtonLink>
                <ButtonLink href={`/esami/${selected.id}`} kind="secondary">
                  Torna a {selected.name}
                </ButtonLink>
              </div>
            </>
          ) : (
            <>
              <p className="mb-8 max-w-[44ch] text-soft">
                Le carte arrivano qui quando superi la verifica di un argomento, oppure quando ne aggiungi di tue.
              </p>
              <ButtonLink href={`/esami/${selected.id}`}>Torna a {selected.name}</ButtonLink>
            </>
          )}
        </>
      ) : (
        <>
          <h1 className="title mb-4">Niente da ripassare</h1>
          <p className="mb-8 max-w-[42ch] text-soft">
            Le carte arrivano qui quando superi la verifica di un argomento, oppure quando ne aggiungi di tue, e tornano nei giorni giusti.
          </p>
          <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
        </>
      )}
    </Page>
  );
}
