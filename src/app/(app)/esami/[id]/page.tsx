import { and, asc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteExam, deleteMaterial, replanExam } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { MoveExam } from "@/components/exam-form";
import { Preparer } from "@/components/preparer";
import { ButtonLink, DaysLeft, Notice, Page } from "@/components/ui";
import { MakePlan, Uploader } from "@/components/uploader";
import { aiConnection, db, exam, material, task, topic } from "@/db";
import { addDays, daysBetween, formatDay, formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Esame" };

export default async function ExamPage({ params }: PageProps<"/esami/[id]">) {
  const { id } = await params;
  const { user, today } = await requireMember();
  const [e] = await db.select().from(exam).where(and(eq(exam.id, id), eq(exam.userId, user.id)));
  if (!e) notFound();

  const [materials, topics, tasks, [connection]] = await Promise.all([
    db
      .select({ id: material.id, name: material.name, kind: material.kind, pages: sql<number>`jsonb_array_length(${material.pages})` })
      .from(material)
      .where(eq(material.examId, id))
      .orderBy(asc(material.createdAt)),
    db
      .select({ id: topic.id, title: topic.title, minutes: topic.minutes, source: topic.source, prepared: sql<boolean>`${topic.questions} is not null` })
      .from(topic)
      .where(eq(topic.examId, id))
      .orderBy(asc(topic.position)),
    db.select({ topicId: task.topicId, day: task.day, kind: task.kind, status: task.status }).from(task).where(eq(task.examId, id)).orderBy(asc(task.day)),
    db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id)),
  ]);

  const days = daysBetween(today, e.date);
  const planned = new Set(topics.map((t) => t.source.materialId));
  const fresh = materials.filter((m) => !planned.has(m.id));
  const rows = topics.map((t) => {
    const mine = tasks.filter((x) => x.topicId === t.id);
    const study = mine.filter((x) => x.kind === "studio");
    const [next, ...later] = mine.filter((x) => x.status === "da_fare" || x.status === "sospeso");
    return { ...t, done: study.length > 0 && study.every((x) => x.status === "fatto"), next, later };
  });

  return (
    <Page>
      <h1 className="title mb-2">{e.name}</h1>
      <p className="text-soft">{formatDay(e.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
      {days > 0 && (
        <div className="mt-8">
          <DaysLeft days={days} />
          <p className="heading mt-3">{days === 1 ? "giorno rimasto" : "giorni rimasti"}</p>
        </div>
      )}

      {days > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-3">Materiali</h2>
          {materials.length === 0 && <p className="mb-4 max-w-[46ch] text-soft">Dispense, slide, appunti. Carica solo quello che è in programma: più roba metti, più il piano si allunga.</p>}
          <ul className="mb-4">
            {materials.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-4 border-t-2 border-line py-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{m.name}</span>
                  <span className="text-base text-soft">
                    {m.pages} {m.pages === 1 ? "pagina" : "pagine"}
                  </span>
                </span>
                {!planned.has(m.id) && (
                  <ActionButton kind="plain" action={deleteMaterial.bind(null, m.id)}>
                    Togli
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
          <Uploader examId={id} connected={Boolean(connection)} />
          <div className="mt-4">
            {fresh.length > 0 &&
              (connection ? (
                <MakePlan examId={id} label={topics.length ? "Aggiungi al piano i materiali nuovi" : "Crea il piano"} />
              ) : (
                <ButtonLink href="/collega">Collega la tua AI per creare il piano</ButtonLink>
              ))}
          </div>
        </section>
      )}

      {topics.length > 0 && (
        <section className="mt-12">
          <h2 className="heading">Il piano</h2>
          <p className="mb-3 text-soft">
            {rows.filter((t) => t.done).length} di {rows.length} {rows.length === 1 ? "argomento chiuso" : "argomenti chiusi"}.
          </p>
          {e.missingMinutes >= 30 && days > 0 && (
            <div className="mb-5">
              <Notice>
                Non ci stai: mancano circa {formatMinutes(e.missingMinutes)} di studio. Ho accorciato le sessioni per coprire tutto. Aggiungi ore dalle impostazioni o sposta l&apos;esame.
              </Notice>
            </div>
          )}
          {connection && (
            <div className="mb-5">
              <Preparer topics={rows.filter((t) => !t.prepared && !t.done).slice(0, 2)} />
            </div>
          )}
          <ol>
            {rows.map((t) => (
              <li key={t.id} className="border-t-2 border-line">
                <Link href={`/argomento/${t.id}`} className="flex min-h-11 items-baseline justify-between gap-4 py-3">
                  <span className="min-w-0">
                    <span className={`block text-lg leading-snug font-semibold ${t.done ? "text-done" : ""}`}>{t.title}</span>
                    {t.later.length > 0 && (
                      <span className="block text-base text-soft">
                        Poi {t.later.map((x) => `${x.kind === "ripasso" ? "ripasso " : ""}${formatDay(x.day, { weekday: "short", day: "numeric", month: "short" })}`).join(", ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right text-base text-soft">
                    {t.next ? (
                      <>
                        {t.done && "Ripasso "}
                        {t.next.day === today ? "oggi" : formatDay(t.next.day, { weekday: "short", day: "numeric", month: "short" })}
                      </>
                    ) : t.done ? (
                      "Chiuso"
                    ) : (
                      "Non in piano"
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="mt-14 space-y-6 border-t-2 border-line pt-6">
        {topics.length > 0 && days > 0 && (
          <div className="space-y-2">
            <p className="text-soft">Se il piano non torna più, lo ridistribuisco sui giorni rimasti. Quello di oggi resta oggi.</p>
            <ActionButton kind="secondary" action={replanExam.bind(null, id)} done="Piano ricalcolato.">
              Ricalcola il piano
            </ActionButton>
          </div>
        )}
        <MoveExam examId={id} date={e.date} min={addDays(today, 1)} />
        <ActionButton kind="plain" action={deleteExam.bind(null, id)} confirm="Tocca ancora per eliminare tutto">
          Elimina esame, materiali e piano
        </ActionButton>
      </section>
    </Page>
  );
}
