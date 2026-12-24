import Link from "next/link";
import { beginHobby } from "@/app/actions";
import type { HobbyNow } from "@/lib/hobby-db";
import { formatMinutes } from "@/lib/time";
import { ActionButton } from "./action-button";
import { ButtonLink } from "./ui";

export function weekLine(h: HobbyNow) {
  if (!h.target) return h.done ? `${formatMinutes(h.done)} questa settimana, tutto in più.` : "Questa settimana non devi niente.";
  if (!h.missing) return `Settimana chiusa: ${formatMinutes(h.done)} su ${formatMinutes(h.target)}.`;
  return `${formatMinutes(h.done)} su ${formatMinutes(h.target)} questa settimana. ${h.missing === 1 ? "Manca" : "Mancano"} ${formatMinutes(h.missing)}.`;
}
export const streakLine = (h: HobbyNow) => {
  const streak = h.streak + (h.target && !h.missing ? 1 : 0);
  const best = Math.max(h.best, streak);
  return `${streak ? `Serie di ${streak} ${streak === 1 ? "settimana" : "settimane"}.` : "Serie a zero."}${best ? ` Record ${best}.` : ""}`;
};

/** Gli hobby nella pagina Oggi, sempre dopo studio e palestra. `main`: non c'è altro sopra. */
export function HobbyCards({ hobbies, paused, main = false }: { hobbies: HobbyNow[]; paused: boolean; main?: boolean }) {
  return hobbies.map((h, i) => (
    <section key={h.id} aria-label={h.name} className={main && i === 0 ? "mt-10" : "mt-12 border-t-2 border-line pt-8"}>
      <h2 className={main && i === 0 ? "title" : "heading"}>{h.name}</h2>
      {h.goal && h.stage && <p className="mt-2 font-semibold">{h.stage.title}</p>}
      <p className={`mt-2 ${h.target && !h.missing ? "text-done" : ""}`}>{weekLine(h)}</p>
      {h.short && h.missing > 0 && <p className="mt-1">Meno ore del solito: c&apos;è un esame vicino.</p>}
      <p className="mt-1 text-soft">
        {streakLine(h)}{" "}
        <Link href={`/hobby/${h.id}`} className="font-semibold text-fg underline underline-offset-4">
          {h.goal ? "Tappe e ore" : "Ore e serie"}
        </Link>
      </p>
      {(!paused || h.open) && (
        <div className="mt-5">
          {h.goal && !h.stage ? (
            <ButtonLink href={`/hobby/${h.id}`} kind="secondary">
              Dividilo in tappe
            </ButtonLink>
          ) : (
            <ActionButton action={beginHobby.bind(null, h.id)} kind={main && i === 0 ? "primary" : "secondary"}>
              {h.open ? `Torna a ${h.name}` : `Inizia ${h.name}`}
            </ActionButton>
          )}
        </div>
      )}
    </section>
  ));
}
