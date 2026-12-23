import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Line } from "@/components/reading";
import { SimulationRunner } from "@/components/simulation";
import { Page } from "@/components/ui";
import { UserError } from "@/lib/errors";
import { gradeSimulation, remainingSimulationSeconds } from "@/lib/simulation";
import { ownSimulation } from "@/lib/simulation-db";
import { formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";
import { localNow } from "@/lib/time";

export const metadata: Metadata = { title: "Simulazione d'esame" };

const VERDICT = {
  giusta: { label: "Giusta", style: "border-done text-done" },
  parziale: { label: "Parziale", style: "border-fg text-fg" },
  sbagliata: { label: "Sbagliata", style: "border-alarm text-alarm" },
} as const;

export default async function SimulationPage({ params }: PageProps<"/simulazione/[id]">) {
  const { id } = await params;
  const { user, profile } = await requireMember();

  let row;
  try {
    row = await ownSimulation(user.id, id);
  } catch (error) {
    if (error instanceof UserError && error.status === 404) notFound();
    throw error;
  }

  const { simulation: s, exam: e } = row;

  if (s.status !== "valutata") {
    const remaining = remainingSimulationSeconds(s.startedAt);
    // Mai passare la risposta attesa (`answer`) al browser prima della correzione.
    const clientQuestions = s.questions.map(({ topicId, topicTitle, question }) => ({ topicId, topicTitle, question }));
    return (
      <Page>
        <p className="mb-3 text-soft">
          <Link href={`/esami/${e.id}`} className="underline underline-offset-4">
            {e.name}
          </Link>
        </p>
        <h1 className="title mb-6">Simulazione</h1>
        <SimulationRunner
          simulationId={s.id}
          status={s.status}
          remainingSeconds={remaining}
          initialRev={s.answersRev}
          initialAnswers={s.answers}
          questions={clientQuestions}
        />
      </Page>
    );
  }

  const checks = s.checks ?? [];
  const summary = gradeSimulation(checks.map((c) => c.verdict));
  const when = formatDay(localNow(s.endedAt ?? s.startedAt, profile.timeZone).day, { day: "numeric", month: "long", year: "numeric" });

  return (
    <Page>
      <p className="mb-3 text-soft">
        <Link href={`/esami/${e.id}`} className="underline underline-offset-4">
          Torna a {e.name}
        </Link>
      </p>
      <h1 className="title">{summary.label}</h1>
      <p className="mt-2 text-soft">Simulazione del {when}. Il voto è indicativo e non tocca la serie né gli impegni.</p>

      <ol className="mt-10 space-y-6">
        {checks.map((c, i) => {
          const v = VERDICT[c.verdict];
          return (
            <li key={i} className={`border-l-4 bg-slab p-4 ${v.style.split(" ")[0]}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/argomento/${c.topicId}`} className="font-semibold text-fg underline underline-offset-4">
                  {c.topicTitle}
                </Link>
                <span className={`text-sm font-bold ${v.style.split(" ")[1]}`}>{v.label}</span>
              </div>
              <p className="mt-3 font-semibold text-fg">
                <Line text={c.question} />
              </p>
              <p className="mt-2 text-base text-soft">
                Hai risposto: {c.given.trim() ? <Line text={c.given} /> : "Nessuna risposta."}
              </p>
              {c.note && (
                <p className="mt-2 text-base text-fg">
                  <Line text={c.note} />
                </p>
              )}
              <p className="mt-2 text-base text-done">
                Risposta attesa: <Line text={c.answer} />
              </p>
            </li>
          );
        })}
      </ol>
    </Page>
  );
}
