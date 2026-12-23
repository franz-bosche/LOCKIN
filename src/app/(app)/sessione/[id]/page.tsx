import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Preparer } from "@/components/preparer";
import { Line } from "@/components/reading";
import { Exam, Timer } from "@/components/session";
import { StartButton } from "@/components/start-button";
import { TopicTabs } from "@/components/topic-tabs";
import { ButtonLink, Notice, Page } from "@/components/ui";
import { db, flashcard } from "@/db";
import { UserError } from "@/lib/errors";
import { requiredSeconds } from "@/lib/streak";
import { elapsedSeconds, ownSession } from "@/lib/study";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Sessione" };

export default async function SessionPage({ params }: PageProps<"/sessione/[id]">) {
  const { id } = await params;
  const { user } = await requireMember();
  const row = await ownSession(user.id, id).catch((e) => (e instanceof UserError ? null : Promise.reject(e)));
  if (!row) notFound();
  const { session: s, task: t, topic: tp } = row;
  const exit = (
    <Link href="/oggi" className="mb-8 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
      Torna a oggi
    </Link>
  );

  if (s.status === "attiva") {
    const cards = await db.select({ id: flashcard.id, front: flashcard.front, back: flashcard.back }).from(flashcard).where(eq(flashcard.topicId, tp.id));
    return (
      <Page>
        {exit}
        <h1 className="heading mb-6">{tp.title}</h1>
        <Timer sessionId={id} seconds={elapsedSeconds(s)} running={Boolean(s.runningSince)} required={requiredSeconds(t.minutes, s.retry)} ready={Boolean(tp.questions)} />
        <div className="mt-12">
          {tp.summary && tp.outline !== null ? <TopicTabs topicId={tp.id} summary={tp.summary} outline={tp.outline} cards={cards} /> : <Preparer topics={[{ id: tp.id, title: tp.title }]} />}
        </div>
      </Page>
    );
  }

  if (s.status === "domande")
    return (
      <Page>
        {exit}
        {t.status === "sospeso" && (
          <div className="mb-6">
            <Notice>La tua AI non ha risposto. Oggi non conta come salto, ma la verifica va finita.</Notice>
          </div>
        )}
        <Exam sessionId={id} questions={(s.questions ?? []).map((q) => q.question)} />
      </Page>
    );

  if (s.status === "annullata")
    return (
      <Page>
        <h1 className="title mb-4">Sessione annullata</h1>
        <p className="mb-8 text-soft">Ne hai aperta un&apos;altra al suo posto.</p>
        <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
      </Page>
    );

  const passed = s.status === "superata";
  const right = (s.checks ?? []).filter((c) => c.ok).length;
  return (
    <Page>
      <h1 className={`title mb-3 ${passed ? "text-done" : ""}`}>{passed ? "Chiusa" : "Non ci siamo"}</h1>
      <p className="mb-8 max-w-[46ch] text-lg">
        {right} {right === 1 ? "giusta" : "giuste"} su {s.checks?.length}. {passed ? `${tp.title} è verificato. Le carte tornano nel ripasso.` : "Leggi cosa mancava, rivedilo per dieci minuti e riprova con domande diverse."}
      </p>
      {s.photoNote && <p className="mb-8 border-l-4 border-line pl-3">{s.photoNote}</p>}
      <ol className="mb-10">
        {(s.checks ?? []).map((c, i) => (
          <li key={`${i}-${c.question}`} className="border-t-2 border-line py-5">
            <h2 className="heading mb-2">
              <Line text={c.question} />
            </h2>
            <p className="mb-3 text-soft">{c.given}</p>
            <p className={`font-semibold ${c.ok ? "text-done" : "text-alarm"}`}>
              {c.ok ? "Giusta." : "Sbagliata."} <Line text={c.note} />
            </p>
            {!c.ok && (
              <p className="mt-2">
                <Line text={c.answer} />
              </p>
            )}
          </li>
        ))}
      </ol>
      <div className="space-y-3">
        {!passed && t.status !== "fatto" && t.status !== "perso" && <StartButton taskId={t.id} label="Riprova adesso" />}
        <ButtonLink href="/oggi" kind={passed ? "primary" : "secondary"}>
          Torna a oggi
        </ButtonLink>
      </div>
    </Page>
  );
}
