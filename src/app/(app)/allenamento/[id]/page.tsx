import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkoutTimer } from "@/components/session";
import { ButtonLink, Page } from "@/components/ui";
import { loadArea, ownActivity } from "@/lib/areas-db";
import { UserError } from "@/lib/errors";
import { requiredSeconds } from "@/lib/streak";
import { elapsedSeconds } from "@/lib/study";
import { formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Allenamento" };

export default async function Workout({ params }: PageProps<"/allenamento/[id]">) {
  const { id } = await params;
  const { user, today } = await requireMember();
  // Prima si chiudono i giorni passati: un allenamento dimenticato aperto non deve sembrare ancora valido.
  await loadArea(user.id, "palestra", today);
  const row = await ownActivity(user.id, id).catch((e) => (e instanceof UserError ? null : Promise.reject(e)));
  if (!row) notFound();

  if (row.status === "attiva")
    return (
      <Page>
        <Link href="/oggi" className="mb-8 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
          Torna a oggi
        </Link>
        <h1 className="heading mb-6">Allenamento</h1>
        <WorkoutTimer id={id} seconds={elapsedSeconds(row)} running={Boolean(row.runningSince)} required={requiredSeconds(row.minutes, false)} />
      </Page>
    );

  const done = row.status === "fatto";
  return (
    <Page>
      <h1 className={`title mb-3 ${done ? "text-done" : ""}`}>{done ? "Fatto" : "Saltato"}</h1>
      <p className="mb-8 max-w-[46ch] text-lg">
        {done ? `${formatMinutes(Math.max(1, Math.round(row.seconds / 60)))} di allenamento. Per oggi basta così.` : "La giornata è finita prima dell'allenamento. Lo recuperi al primo giorno libero."}
      </p>
      <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
    </Page>
  );
}
