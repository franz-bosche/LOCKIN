import Link from "next/link";
import { beginWorkout } from "@/app/actions";
import { nextAreaDay } from "@/lib/areas";
import type { loadArea } from "@/lib/areas-db";
import { formatDay, formatMinutes, type Day } from "@/lib/time";
import { ActionButton } from "./action-button";

type Gym = NonNullable<Awaited<ReturnType<typeof loadArea>>>;

/** L'allenamento nella pagina Oggi. `main`: non c'è un esame, quindi è lui la cosa principale. */
export function GymCard({ gym, today, paused, main = false }: { gym: Gym; today: Day; paused: boolean; main?: boolean }) {
  const open = gym.late ?? gym.activity;
  const done = open?.status === "fatto";
  const running = open?.status === "attiva";
  const due = gym.state !== "riposo";
  // La giornata si chiude a mezzanotte, ma chi ha appena finito vuole vedere la serie salire subito.
  const streak = gym.streak + (done ? 1 : 0);
  const best = Math.max(gym.best, streak);
  const next = formatDay(nextAreaDay(gym, today));

  const short = Boolean(gym.near?.daysLeft) && due && !done && !running && !paused;
  const plan = gym.next ? `${gym.next.name}. ` : "";
  const title = done ? "Allenamento fatto" : running ? "Allenamento in corso" : paused ? "Allenamenti in pausa" : due ? "Allenamento" : "Oggi riposo";
  const detail = done
    ? `Il prossimo è ${next}${gym.next ? `: ${gym.next.name}` : ""}.`
    : running
      ? `${open.workout ? `${open.workout}. ` : ""}Il timer ti aspetta.`
      : paused
        ? "Riprendono quando finisce la pausa."
        : gym.state === "esame"
          ? "Oggi hai l'esame: se ti alleni conta, se no non è un salto."
          : gym.state === "recupero"
            ? `${plan}Recupero di quello saltato, ${formatMinutes(gym.todayMinutes)}.`
            : gym.state === "facoltativo"
              ? `${plan}L'orario di oggi è passato: se lo fai conta, se no si parte ${next}.`
              : due
                ? `${plan}Alle ${gym.time}, ${formatMinutes(gym.todayMinutes)}.`
                : `Il prossimo è ${next}.`;

  return (
    <section aria-label="Palestra" className={main ? "mt-10" : "mt-12 border-t-2 border-line pt-8"}>
      <h2 className={`${main ? "title" : "heading"} ${done ? "text-done" : ""}`}>{title}</h2>
      <p className="mt-2">{detail}</p>
      {short && (
        <p className="mt-1">
          Versione corta: {gym.near!.daysLeft === 1 ? "domani hai" : `tra ${gym.near!.daysLeft} giorni hai`} {gym.near!.name}.
        </p>
      )}
      <p className="mt-1 text-soft">
        {streak ? `Serie di ${streak} ${streak === 1 ? "allenamento" : "allenamenti"}.` : "Serie a zero."}
        {best > 0 && ` Record ${best}.`}{" "}
        <Link href={gym.sheet ? "/palestra" : "/palestra/scheda"} className="font-semibold text-fg underline underline-offset-4">
          {gym.sheet ? "Scheda e progressi" : "Aggiungi la scheda"}
        </Link>
      </p>
      {!done && (running || (due && !paused)) && (
        <div className="mt-5">
          <ActionButton action={beginWorkout} kind={main ? "primary" : "secondary"}>
            {running ? "Torna all'allenamento" : "Inizia l'allenamento"}
          </ActionButton>
        </div>
      )}
    </section>
  );
}
