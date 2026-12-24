import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { beginHobby, closeHobbyStage, removeHobby } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { streakLine, weekLine } from "@/components/hobby-cards";
import { StagesEditor, WeeklyForm } from "@/components/hobby-form";
import { Page } from "@/components/ui";
import { aiConnection, db } from "@/db";
import { forecast, STAGE_MINUTES, stagesText } from "@/lib/hobby";
import { hobbyTime, loadHobbies } from "@/lib/hobby-db";
import { formatDay, formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Hobby" };

export default async function Hobby({ params }: PageProps<"/hobby/[id]">) {
  const { id } = await params;
  const { user, today } = await requireMember();
  const h = (await loadHobbies(user.id, today)).find((x) => x.id === id);
  if (!h) notFound();
  const [time, [ai]] = await Promise.all([hobbyTime(id), db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id))]);
  const stages = h.stages ?? [];
  const spent = h.stage ? time.on(h.stage.title) : 0;
  const plan = h.finishedOn ? null : forecast(stages, spent, h.weekly, today, h.deadline);
  const todo = stagesText(stages.filter((s) => !s.doneOn));
  const editor = <StagesEditor key={todo} id={id} initial={todo} ai={Boolean(ai)} />;

  return (
    <Page>
      <Link href="/hobby" className="mb-6 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
        Tutti gli hobby
      </Link>
      <h1 className="title">{h.name}</h1>
      {h.goal && <p className="mt-2 text-lg">{h.goal}</p>}
      {h.finishedOn ? (
        <p className="mt-4 text-lg font-semibold text-done">
          Raggiunto {formatDay(h.finishedOn)}, con {formatMinutes(time.total)} di lavoro.
        </p>
      ) : (
        <>
          <p className="mt-4">{weekLine(h)}</p>
          {h.short && <p>Meno ore del solito: c&apos;è un esame vicino.</p>}
          <p className="text-soft">
            {streakLine(h)} In tutto {formatMinutes(time.total)}.
          </p>
          {(!h.goal || h.stage) && (
            <div className="mt-6">
              <ActionButton action={beginHobby.bind(null, id)}>{h.open ? "Torna al timer" : "Inizia adesso"}</ActionButton>
            </div>
          )}
        </>
      )}

      {h.goal && (stages.length > 0 || !h.finishedOn) && (
        <section className="mt-10 border-t-2 border-line pt-8">
          <h2 className="heading mb-4">Tappe</h2>
          {plan && (
            <p className="mb-4">
              Di questo passo arrivi verso {formatDay(plan.end)}.
              {plan.needed && ` La scadenza è ${formatDay(h.deadline!)}: per farcela servono ${formatMinutes(plan.needed)} a settimana.`}
            </p>
          )}
          {stages.length > 0 && (
            <ol className="mb-8">
              {stages.map((s) => {
                const current = s === h.stage || s.title === h.stage?.title;
                return (
                  <li key={s.title} className={`border-t-2 border-line py-4 ${s.doneOn ? "text-done" : current ? "" : "text-soft"}`}>
                    <p className={current ? "text-lg font-semibold" : ""}>{s.title}</p>
                    <p className="text-base text-soft">
                      {s.doneOn ? `Chiusa ${formatDay(s.doneOn)}` : current ? `${formatMinutes(spent)} fatti${s.minutes ? ` su circa ${formatMinutes(s.minutes)}` : ""}` : s.minutes ? `Circa ${formatMinutes(s.minutes)}` : "Senza stima"}
                    </p>
                    {current && (
                      <div className="mt-3">
                        {spent < STAGE_MINUTES ? (
                          <p>Per chiuderla lavoraci prima almeno {STAGE_MINUTES} minuti con il timer.</p>
                        ) : (
                          <ActionButton key={s.title} kind="secondary" action={closeHobbyStage.bind(null, id, s.title)} confirm="Tocca ancora: so farlo davvero">
                            Tappa raggiunta
                          </ActionButton>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {!h.finishedOn &&
            (todo ? (
              <details className="border-2 border-line bg-slab p-4">
                <summary className="min-h-11 cursor-pointer content-center font-semibold">Cambia le tappe</summary>
                <div className="mt-4">{editor}</div>
              </details>
            ) : (
              editor
            ))}
        </section>
      )}

      {!h.finishedOn && (
        <section className="mt-10 border-t-2 border-line pt-8">
          <WeeklyForm id={id} weekly={h.weekly} />
        </section>
      )}
      <div className="mt-10 border-t-2 border-line pt-6">
        <ActionButton kind="plain" action={removeHobby.bind(null, id)} confirm="Tocca ancora: perdi serie e ore">
          Elimina questo hobby
        </ActionButton>
      </div>
    </Page>
  );
}
