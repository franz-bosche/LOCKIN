import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { beginSimulation, deleteExam, deleteMaterial, replanExam } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { SaveWeakCard } from "@/components/cards";
import { MoveExam } from "@/components/exam-form";
import { Preparer } from "@/components/preparer";
import { Line } from "@/components/reading";
import { ButtonLink, DaysLeft, Notice, Page } from "@/components/ui";
import { MakePlan, Uploader } from "@/components/uploader";
import { aiConnection, db, exam, flashcard, material, task, topic } from "@/db";
import { missingPages, size } from "@/lib/coverage";
import { isTopicClosed } from "@/lib/progress";
import { SIMULATION_QUESTIONS } from "@/lib/simulation";
import { simulationSummaryForExam } from "@/lib/simulation-db";
import { cardStatsByExam, MAX_CARD_FRONT, studyOverview, weakSpotsForExam } from "@/lib/study";
import { addDays, daysBetween, formatDay, formatMinutes, localNow } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Esame" };

export default async function ExamPage({ params }: PageProps<"/esami/[id]">) {
  const { id } = await params;
  const { user, profile, today } = await requireMember();
  const [e] = await db.select().from(exam).where(and(eq(exam.id, id), eq(exam.userId, user.id)));
  if (!e) notFound();

  const [materials, topics, tasks, [connection], weak, sim, overview, [examCards]] = await Promise.all([
    db
      .select({ id: material.id, name: material.name, kind: material.kind, pages: sql<number>`jsonb_array_length(${material.pages})` })
      .from(material)
      .where(eq(material.examId, id))
      .orderBy(asc(material.createdAt)),
    db
      .select({ id: topic.id, title: topic.title, minutes: topic.minutes, source: topic.source, known: topic.known, prepared: sql<boolean>`${topic.questions} is not null` })
      .from(topic)
      .where(eq(topic.examId, id))
      .orderBy(asc(topic.position)),
    db
      .select({ id: task.id, topicId: task.topicId, day: task.day, kind: task.kind, status: task.status, minutes: task.minutes, part: task.part, parts: task.parts, share: task.share })
      .from(task)
      .where(eq(task.examId, id))
      .orderBy(asc(task.day), asc(task.sort)),
    db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id)),
    weakSpotsForExam(user.id, id, { verified: true }),
    simulationSummaryForExam(user.id, id, { verified: true }),
    studyOverview({ userId: user.id, today, weekly: profile.weekly }),
    cardStatsByExam(user.id, today, id),
  ]);
  const weakTopicIds = weak.topics.map((tp) => tp.topicId);
  const savedFronts = new Set(
    weakTopicIds.length
      ? (
          await db
            .select({ topicId: flashcard.topicId, front: flashcard.front })
            .from(flashcard)
            .where(and(eq(flashcard.userId, user.id), inArray(flashcard.topicId, weakTopicIds)))
        ).map((c) => `${c.topicId}\0${c.front}`)
      : [],
  );
  const totalMistakes = weak.topics.reduce((sum, tp) => sum + tp.mistakes.length, 0);

  const days = daysBetween(today, e.date);
  const sourcesByMaterial = new Map<string, (typeof topics)[number]["source"][]>();
  for (const t of topics) {
    const list = sourcesByMaterial.get(t.source.materialId);
    if (list) list.push(t.source);
    else sourcesByMaterial.set(t.source.materialId, [t.source]);
  }
  const planned = new Set(sourcesByMaterial.keys());
  const fresh = materials.filter((m) => !planned.has(m.id));
  const tasksByTopic = new Map<string, typeof tasks>();
  for (const x of tasks) {
    const list = tasksByTopic.get(x.topicId);
    if (list) list.push(x);
    else tasksByTopic.set(x.topicId, [x]);
  }
  const rows = topics.map((t) => {
    const mine = tasksByTopic.get(t.id) ?? [];
    return { ...t, done: isTopicClosed(mine, t.known), planned: mine.some((x) => x.status !== "perso") };
  });
  const knownCount = rows.filter((t) => t.known).length;
  const titles = new Map(topics.map((t) => [t.id, t.title]));
  const visible = tasks.filter((x) => x.status !== "perso" && x.day >= today);
  const hasExportable = visible.some((x) => x.status === "da_fare" || x.status === "sospeso");
  const lastStudy = visible.filter((x) => x.kind === "studio" && x.status !== "fatto").at(-1)?.day;
  // Con un esame solo non c'è niente da dividere né da riservare.
  const sharedIds = new Set(overview.days.filter((d) => d.day > today && d.parts.some((p) => p.examId === id)).flatMap((d) => d.parts.map((p) => p.examId)));
  const sharedWith = overview.exams.filter((x) => x.id !== id && sharedIds.has(x.id)).map((x) => x.name);
  const focusFrom = overview.exams.length > 1 ? overview.exams.find((x) => x.id === id)?.focusFrom : null;
  const agendaByDay = new Map<string, typeof visible>();
  for (const x of visible) {
    const list = agendaByDay.get(x.day);
    if (list) list.push(x);
    else agendaByDay.set(x.day, [x]);
  }
  const agenda = [...agendaByDay.entries()].map(([day, items]) => ({ day, items }));
  // Solo dei materiali già nel piano: quelli nuovi hanno il loro bottone.
  const left = materials
    .filter((m) => planned.has(m.id))
    .flatMap((m) => missingPages(m.pages, sourcesByMaterial.get(m.id) ?? []))
    .reduce((n, r) => n + size(r), 0);

  // Appena c'è qualcosa da vedere sta sopra il piano, che può essere lungo; prima sarebbe solo d'ingombro.
  const practiced = weak.hasChecks || sim.readyQuestionCount > 0 || (examCards?.ready ?? 0) > 0;
  const practice = topics.length > 0 && (
    <section className="mt-12">
      <h2 className="heading mb-3">Simulazione d&apos;esame</h2>
      {sim.openSimulationId ? (
        <ButtonLink href={`/simulazione/${sim.openSimulationId}`} kind="secondary">
          Riprendi simulazione
        </ButtonLink>
      ) : sim.readyQuestionCount >= SIMULATION_QUESTIONS ? (
        <div className="space-y-2">
          <p className="text-soft">6 domande dagli argomenti che hai già verificato, 45 minuti senza pausa, voto indicativo in trentesimi. Non tocca la serie.</p>
          <ActionButton kind="secondary" action={beginSimulation.bind(null, id)}>
            Avvia simulazione (45 min)
          </ActionButton>
        </div>
      ) : (
        <p className="text-soft">
          Si sblocca quando superi la verifica di almeno un argomento: le domande arrivano solo da quelli.
        </p>
      )}
      {sim.past.length > 0 && (
        <ul className="mt-5">
          {sim.past.map((p) => {
            const day = localNow(p.endedAt ?? p.startedAt, profile.timeZone).day;
            const grade = p.grade ?? 0;
            return (
              <li key={p.id} className="border-t-2 border-line">
                <Link href={`/simulazione/${p.id}`} className="flex min-h-11 items-baseline justify-between gap-4 py-3">
                  <span className="font-semibold">{formatDay(day, { day: "numeric", month: "long", year: "numeric" })}</span>
                  <span className={`shrink-0 font-bold ${grade >= 18 ? "text-done" : "text-alarm"}`}>
                    {grade >= 18 ? `${grade}/30` : `${grade}/30 — insufficiente`}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {days >= 0 && examCards && examCards.ready > 0 && (
        <div className="mt-6 border-t-2 border-line pt-4 space-y-2">
          <h3 className="text-lg font-semibold">Carte da ripassare</h3>
          <div className="flex flex-wrap gap-3">
            {examCards.due > 0 && (
              <ButtonLink href={`/ripasso?esame=${id}`} kind="secondary">
                {examCards.due === 1 ? "Ripassa 1 carta" : `Ripassa ${examCards.due} carte`}
              </ButtonLink>
            )}
            {(examCards.due === 0 || examCards.ready > examCards.due) && (
              <ButtonLink href={`/ripasso?esame=${id}&extra=1`} kind={examCards.due > 0 ? "plain" : "secondary"}>
                Ripasso extra ({examCards.ready} {examCards.ready === 1 ? "carta" : "carte"})
              </ButtonLink>
            )}
          </div>
        </div>
      )}
      <details className="mt-6 border-t-2 border-line pt-4">
        <summary className="min-h-11 cursor-pointer font-semibold">
          {totalMistakes > 0 ? `Punti deboli (${totalMistakes})` : "Punti deboli"}
        </summary>
        {!weak.hasChecks ? (
          <p className="mt-3 text-soft">Nessuna verifica ancora fatta per questo esame.</p>
        ) : weak.topics.length === 0 ? (
          <p className="mt-3 text-soft">Nessun errore aperto nelle verifiche.</p>
        ) : (
          <ol className="mt-3 space-y-6">
            {weak.topics.map((tp) => (
              <li key={tp.topicId} className="border-t-2 border-line pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <Link href={`/argomento/${tp.topicId}`} className="min-w-0 text-lg font-semibold underline underline-offset-4">
                    {tp.topicTitle}
                  </Link>
                  <span className="shrink-0 text-sm text-soft">
                    {tp.mistakes.length} {tp.mistakes.length === 1 ? "errore" : "errori"}
                  </span>
                </div>
                <ul className="mt-3 space-y-4">
                  {tp.mistakes.map((m) => (
                    <li key={m.question} className="border-l-4 border-alarm bg-slab p-3">
                      <p className="font-semibold">
                        <Line text={m.question} />
                      </p>
                      <p className="mt-2 text-base text-soft">
                        Hai risposto: <Line text={m.given} />
                      </p>
                      {m.note && (
                        <p className="mt-2 text-base">
                          <Line text={m.note} />
                        </p>
                      )}
                      <p className="mt-2 text-base text-done">
                        Risposta attesa: <Line text={m.answer} />
                      </p>
                      <SaveWeakCard
                        topicId={tp.topicId}
                        front={m.question}
                        back={m.answer}
                        savedInitially={savedFronts.has(`${tp.topicId}\0${m.question.trim().slice(0, MAX_CARD_FRONT)}`)}
                      />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </details>
    </section>
  );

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

      {practiced && practice}

      {topics.length > 0 && (
        <section className="mt-12">
          <h2 className="heading">Il piano</h2>
          <p className="mb-3 text-soft">
            {rows.filter((t) => t.done).length} di {rows.length} {rows.length === 1 ? "argomento chiuso" : "argomenti chiusi"}
            {knownCount > 0 ? `, ${knownCount} ${knownCount === 1 ? "lo sai già" : "li sai già"}` : ""}.
            {lastStudy && ` Finisci di studiare ${formatDay(lastStudy)}, poi solo ripassi.`}
            {sharedWith.length > 0 && ` Le ore di ogni giorno sono divise con ${new Intl.ListFormat("it").format(sharedWith)}.`}
            {focusFrom && focusFrom > today && ` Da ${formatDay(focusFrom)} lavori solo a questo esame.`}
          </p>
          {e.missingMinutes >= 30 && days > 0 && (
            <div className="mb-5">
              <Notice>
                Non ci stai: mancano circa {formatMinutes(e.missingMinutes)} di studio. Ho accorciato le sessioni per coprire tutto. Aggiungi ore dalle impostazioni o sposta l&apos;esame.
              </Notice>
            </div>
          )}
          {left > 0 && days > 0 && connection && (
            <div className="mb-5 space-y-3">
              <Notice>Il piano è incompleto: {left} pagine sono rimaste fuori.</Notice>
              <MakePlan examId={id} label="Completa il piano" />
            </div>
          )}
          {connection && (
            <div className="mb-5">
              <Preparer topics={rows.filter((t) => !t.prepared && !t.done && !t.known).slice(0, 2)} />
            </div>
          )}
          {hasExportable && (
            <div className="mb-6 space-y-2">
              <ButtonLink href={`/api/calendario/${id}`} kind="secondary" external>
                Scarica calendario (.ics)
              </ButtonLink>
              <p className="text-sm text-soft">Il file è una copia del piano attuale: se il piano cambia, va riscaricato.</p>
            </div>
          )}
          <ol>
            {agenda.map(({ day, items }) => (
              <li key={day} className="border-t-2 border-line py-3">
                <h3 className="text-base text-soft">{day === today ? "Oggi" : formatDay(day, { weekday: "long", day: "numeric", month: "long" })}</h3>
                <ul>
                  {items.map((x) => (
                    <li key={x.id}>
                      <Link href={`/argomento/${x.topicId}`} className="flex min-h-11 items-baseline justify-between gap-4 py-1">
                        <span className={`min-w-0 text-lg leading-snug font-semibold ${x.status === "fatto" ? "text-done" : ""}`}>
                          {x.kind === "ripasso" && "Ripassa: "}
                          {titles.get(x.topicId)}
                          {x.parts > 1 && ` (parte ${x.part} di ${x.parts})`}
                        </span>
                        <span className="shrink-0 text-base text-soft">{x.status === "fatto" ? "Fatto" : formatMinutes(x.minutes)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {days >= 0 && examCards && examCards.ready > 0 && (
        <div className="mt-6 border-t-2 border-line pt-4 space-y-2">
          <h3 className="text-lg font-semibold">Carte da ripassare</h3>
          <div className="flex flex-wrap gap-3">
            {examCards.due > 0 && (
              <ButtonLink href={`/ripasso?esame=${id}`} kind="secondary">
                {examCards.due === 1 ? "Ripassa 1 carta" : `Ripassa ${examCards.due} carte`}
              </ButtonLink>
            )}
            {(examCards.due === 0 || examCards.ready > examCards.due) && (
              <ButtonLink href={`/ripasso?esame=${id}&extra=1`} kind={examCards.due > 0 ? "plain" : "secondary"}>
                Ripasso extra ({examCards.ready} {examCards.ready === 1 ? "carta" : "carte"})
              </ButtonLink>
            )}
          </div>
        </div>
      )}
      <details className="mt-6 border-t-2 border-line pt-4">
            <summary className="min-h-11 cursor-pointer font-semibold">Tutti gli argomenti</summary>
            <ol>
              {rows.map((t) => (
                <li key={t.id} className="border-t-2 border-line">
                  <Link href={`/argomento/${t.id}`} className="flex min-h-11 items-baseline justify-between gap-4 py-3">
                    <span className={`min-w-0 leading-snug font-semibold ${t.done ? "text-done" : ""}`}>{t.title}</span>
                    <span className="shrink-0 text-base text-soft">
                      {t.known ? "Lo sai già" : t.done ? "Chiuso" : t.planned ? `pagine ${t.source.from}-${t.source.to}` : "Non in piano"}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </details>
        </section>
      )}

      {!practiced && practice}

      <section className="mt-14 space-y-6 border-t-2 border-line pt-6">
        {topics.length > 0 && days > 0 && (
          <div className="space-y-2">
            <p className="text-soft">Se il piano non torna più, lo ridistribuisco sui giorni rimasti. Più ore metti, prima finisci. Quello di oggi resta oggi.</p>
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
