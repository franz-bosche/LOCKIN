import { awaitingResult } from "@/lib/libretto-db";
import type { Day } from "@/lib/time";
import { ButtonLink } from "./ui";

/** In Oggi, dopo la data di un esame: chiede com'è andata finché non lo si dice. */
export async function OutcomeNote({ userId, today }: { userId: string; today: Day }) {
  const exams = await awaitingResult(userId, today);
  return exams.map((e) => (
    <section key={e.id} aria-label={`Esito di ${e.name}`} className="mt-8 border-l-4 border-fg pl-4">
      <p className="mb-3 font-semibold">Com&apos;è andata {e.name}?</p>
      <ButtonLink href={`/esami/${e.id}`} kind="secondary">
        Segna l&apos;esito
      </ButtonLink>
    </section>
  ));
}
