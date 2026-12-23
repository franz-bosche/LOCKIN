import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Preparer } from "@/components/preparer";
import { StartButton } from "@/components/start-button";
import { TopicTabs } from "@/components/topic-tabs";
import { ButtonLink, Page } from "@/components/ui";
import { aiConnection, db, exam, flashcard, material, task, topic } from "@/db";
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
        <div className="mb-10">
          <StartButton taskId={next.id} label={next.status === "sospeso" ? "Riprova la verifica" : next.day > today ? "Inizia in anticipo" : "Inizia la sessione"} />
          {next.day > today && <p className="mt-2 text-soft">In programma {formatDay(next.day)}.</p>}
        </div>
      )}
      {t.summary && t.outline !== null ? (
        <TopicTabs topicId={id} summary={t.summary} outline={t.outline} cards={cards} questions={passed ? t.questions : null} />
      ) : connection ? (
        <Preparer topics={[{ id, title: t.title }]} />
      ) : (
        <ButtonLink href="/collega">Collega la tua AI per preparare il materiale</ButtonLink>
      )}
    </Page>
  );
}
