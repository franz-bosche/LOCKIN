import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { markTopicKnown, unmarkTopicKnown } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { TopicCards } from "@/components/cards";
import { Preparer } from "@/components/preparer";
import { StartButton } from "@/components/start-button";
import { TopicTabs } from "@/components/topic-tabs";
import { ButtonLink, Page } from "@/components/ui";
import { aiConnection, db, exam, flashcard, material, task, topic } from "@/db";
import { isTopicClosed } from "@/lib/progress";
import { formatDay, formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Argomento" };

export default async function TopicPage({ params }: PageProps<"/argomento/[id]">) {
  const { id } = await params;
  const { user, today } = await requireMember();
  const [row] = await db
    .select({ topic, exam })
    .from(topic)
    .innerJoin(exam, eq(exam.id, topic.examId))
    .where(and(eq(topic.id, id), eq(topic.userId, user.id)));
  if (!row) notFound();
  const { topic: t, exam: e } = row;

  const [cards, tasks, [source], [connection]] = await Promise.all([
    db.select({ id: flashcard.id, front: flashcard.front, back: flashcard.back }).from(flashcard).where(eq(flashcard.topicId, id)),
    db.select().from(task).where(eq(task.topicId, id)).orderBy(task.day, task.sort),
    db.select({ name: material.name }).from(material).where(eq(material.id, t.source.materialId)),
    db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id)),
  ]);
  const next = tasks.find((x) => x.status === "da_fare" || x.status === "sospeso");
  // Le domande sono quelle della verifica: si vedono solo dopo averla superata.
  const passed = tasks.some((x) => x.status === "fatto");
  const closed = isTopicClosed(tasks, t.known);

  return (
    <Page>
      <p className="mb-3 text-soft">
        <Link href={`/esami/${e.id}`} className="underline underline-offset-4">
          {e.name}
        </Link>
      </p>
      <h1 className="title mb-3">{t.title}</h1>
      <p className="mb-6 text-soft">
        {source?.name}, {t.source.from === t.source.to ? `pagina ${t.source.from}` : `pagine ${t.source.from}-${t.source.to}`}. {formatMinutes(t.minutes)} di studio.
      </p>
      {next && e.date > today && (
        <div className="mb-8">
          <StartButton taskId={next.id} label={next.status === "sospeso" ? "Riprova la verifica" : next.day > today ? "Inizia in anticipo" : "Inizia la sessione"} />
          {next.day > today && <p className="mt-2 text-soft">In programma {formatDay(next.day)}.</p>}
        </div>
      )}
      {e.date > today && (t.known || !closed) && (
        <div className="mb-10 border-t-2 border-line pt-4">
          {t.known ? (
            <>
              <p className="mb-3 text-soft">
                Segnato come &ldquo;Lo sai già&rdquo;: esce dallo studio da domani e resta nei ripassi. Quello che è in programma oggi resta da fare.
              </p>
              <ActionButton kind="secondary" action={unmarkTopicKnown.bind(null, id)}>
                Annulla &ldquo;Lo so già&rdquo;
              </ActionButton>
            </>
          ) : (
            <>
              <p className="mb-3 text-soft">
                Esce dallo studio da domani, resta nei ripassi e il piano si ricalcola. Quello che è in programma oggi resta da fare.
              </p>
              <ActionButton kind="secondary" action={markTopicKnown.bind(null, id)}>
                Lo so già
              </ActionButton>
            </>
          )}
        </div>
      )}
      {t.summary && t.outline !== null ? (
        <TopicTabs topicId={id} summary={t.summary} outline={t.outline} cards={cards} questions={passed ? t.questions : null} />
      ) : (
        <>
          {connection ? (
            <Preparer topics={[{ id, title: t.title }]} />
          ) : (
            <ButtonLink href="/collega">Collega la tua AI per preparare il materiale</ButtonLink>
          )}
          <section className="mt-10 border-t-2 border-line pt-6">
            <h2 className="heading mb-3">Carte</h2>
            <TopicCards topicId={id} cards={cards} />
          </section>
        </>
      )}
    </Page>
  );
}
