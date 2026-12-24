import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { weekLine } from "@/components/hobby-cards";
import { HobbyTimer } from "@/components/session";
import { ButtonLink, Page } from "@/components/ui";
import { UserError } from "@/lib/errors";
import { loadHobbies, ownHobbySession } from "@/lib/hobby-db";
import { elapsedSeconds } from "@/lib/study";
import { formatMinutes } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Hobby" };

export default async function HobbySession({ params }: PageProps<"/hobby/sessione/[id]">) {
  const { id } = await params;
  const { user, today } = await requireMember();
  const row = await ownHobbySession(user.id, id).catch((e) => (e instanceof UserError ? null : Promise.reject(e)));
  const h = row && (await loadHobbies(user.id, today)).find((x) => x.id === row.hobby.id);
  if (!row || !h) notFound();
  const s = row.session;
  const seconds = elapsedSeconds(s);

  if (s.status === "attiva") {
    const before = Math.max(0, h.target - (h.done - Math.floor(seconds / 60)));
    return (
      <Page>
        <Link href="/oggi" className="mb-8 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
          Torna a oggi
        </Link>
        <h1 className="heading mb-2">{h.name}</h1>
        {s.stage && <p className="mb-6">{s.stage}</p>}
        <HobbyTimer id={id} seconds={seconds} running={Boolean(s.runningSince)} missing={before ? formatMinutes(before) : null} />
      </Page>
    );
  }
  return (
    <Page>
      <h1 className="title mb-3 text-done">Fatto</h1>
      <p className="mb-2 text-lg">
        {seconds < 60 ? "Meno di un minuto" : formatMinutes(Math.floor(seconds / 60))} di {h.name}.
      </p>
      <p className="mb-8">{weekLine(h)}</p>
      <div className="space-y-3">
        <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
        {h.goal && !h.finishedOn && (
          <ButtonLink href={`/hobby/${h.id}`} kind="secondary">
            Ho raggiunto la tappa
          </ButtonLink>
        )}
      </div>
    </Page>
  );
}
