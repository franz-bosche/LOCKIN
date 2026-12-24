import type { Metadata } from "next";
import { removeGym } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { GymForm } from "@/components/gym-form";
import { ButtonLink, Page } from "@/components/ui";
import { loadArea, pastWorkouts } from "@/lib/areas-db";
import { change, exerciseText, gymProgress, setText } from "@/lib/gym";
import { formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Palestra" };

const RULE = "Se salti, la serie va a zero e l'allenamento slitta al primo giorno libero. Mai due nello stesso giorno. Negli ultimi 14 giorni prima di un esame gli allenamenti si accorciano da soli.";

export default async function Gym({ searchParams }: PageProps<"/palestra">) {
  const { user, today } = await requireMember();
  const gym = await loadArea(user.id, "palestra", today);
  if (!gym)
    return (
      <Page>
        <h1 className="title mb-4">Palestra</h1>
        <p className="mb-8 max-w-[50ch] text-soft">{RULE}</p>
        <GymForm active={false} thenHobby={(await searchParams).poi === "hobby"} initial={{ days: [0, 2, 4], time: "18:00", minutes: 60 }} />
      </Page>
    );

  const progress = gymProgress(await pastWorkouts(user.id, "palestra"));
  return (
    <Page>
      <h1 className="title mb-8">Palestra</h1>

      <section className="border-t-2 border-line py-8">
        <h2 className="heading mb-4">Scheda</h2>
        {gym.sheet ? (
          <>
            <ul className="mb-6 space-y-5">
              {gym.sheet.map((w) => (
                <li key={w.name}>
                  <h3 className="font-semibold">
                    {w.name}
                    {w.name === gym.next?.name && <span className="font-normal text-soft">, la prossima</span>}
                  </h3>
                  <ul className="mt-1 space-y-1 text-soft">
                    {w.exercises.map((e) => (
                      <li key={e.name}>{exerciseText(e)}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <ButtonLink href="/palestra/scheda" kind="secondary">
              Cambia la scheda
            </ButtonLink>
          </>
        ) : (
          <>
            <p className="mb-5 max-w-[50ch]">Senza scheda conto solo il tempo. Con la scheda segni i pesi e vedi se migliori.</p>
            <ButtonLink href="/palestra/scheda">Aggiungi la scheda</ButtonLink>
          </>
        )}
      </section>

      {(gym.sheet || progress.length > 0) && (
        <section className="border-t-2 border-line py-8">
          <h2 className="heading mb-1">Progressi</h2>
          {progress.length === 0 ? (
            <p className="text-soft">Qui trovi i pesi di ogni esercizio, dal primo allenamento che chiudi.</p>
          ) : (
            <>
              <p className="mb-4 text-soft">La serie migliore di ogni allenamento.</p>
              <ul className="space-y-2">
                {progress.map((p) => {
                  const now = p.times[0]!;
                  const first = p.times.at(-1)!;
                  return (
                    <li key={p.name}>
                      <details className="border-2 border-line bg-slab px-4 py-2">
                        <summary className="min-h-11 cursor-pointer content-center">
                          <strong>{p.name}</strong>: {setText(now.best, p.reps)}
                          {p.times.length > 1 && <span className="text-soft">, {change(first.best, now.best, p.reps)} dall&apos;inizio</span>}
                        </summary>
                        <ul className="mt-2 mb-2 space-y-1">
                          {p.times.slice(0, 12).map((t) => (
                            <li key={t.day} className="flex justify-between gap-3">
                              <span className="text-soft">{formatDay(t.day, { day: "numeric", month: "long" })}</span>
                              <span>{setText(t.best, p.reps)}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="border-t-2 border-line py-8">
        <h2 className="heading mb-2">Giorni e orario</h2>
        <p className="mb-6 max-w-[50ch] text-soft">{RULE}</p>
        <GymForm active initial={{ days: gym.days, time: gym.time, minutes: gym.minutes }} />
      </section>
      <div className="border-t-2 border-line pt-6">
        <ActionButton kind="plain" action={removeGym} confirm="Tocca ancora: perdi serie e scheda">
          Togli la palestra
        </ActionButton>
      </div>
    </Page>
  );
}
