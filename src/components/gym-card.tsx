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

  const title = done ? "Allenamento fatto" : running ? "Allenamento in corso" : paused ? "Allenamenti in pausa" : due ? "Allenamento" : "Oggi riposo";
  const detail = done
    ? `Il prossimo è ${next}.`
    : running
      ? "Il timer ti aspetta."
      : paused
        ? "Riprendono quando finisce la pausa."
        : gym.state === "recupero"
          ? `Recupero di quello saltato, ${formatMinutes(gym.minutes)}.`
          : gym.state === "facoltativo"
            ? `L'orario di oggi è passato: se lo fai conta, se no si parte ${next}.`
            : due
              ? `Alle ${gym.time}, ${formatMinutes(gym.minutes)}.`
              : `Il prossimo è ${next}.`;

  return (
    <section aria-label="Palestra" className={main ? "mt-10" : "mt-12 border-t-2 border-line pt-8"}>
      <h2 className={`${main ? "title" : "heading"} ${done ? "text-done" : ""}`}>{title}</h2>
      <p className="mt-2">{detail}</p>
      <p className="mt-1 text-soft">
        {streak ? `Serie di ${streak} ${streak === 1 ? "allenamento" : "allenamenti"}.` : "Serie a zero."}
        {best > 0 && ` Record ${best}.`}{" "}
        <Link href="/palestra" className="font-semibold text-fg underline underline-offset-4">
          Giorni e orario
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
