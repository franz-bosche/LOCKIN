"use client";
import { useState, useTransition, type FormEvent } from "react";
import { createProfile, updateSchedule } from "@/app/actions";
import { formatMinutes } from "@/lib/time";
import { Button, Field, Notice } from "./ui";

const DAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

export function ScheduleForm({ initial, mode }: { initial: { mainTime: string; weekly: number[] }; mode: "nuovo" | "modifica" }) {
  const [mainTime, setMainTime] = useState(initial.mainTime);
  const [weekly, setWeekly] = useState(initial.weekly);
  const [study, setStudy] = useState(true);
  const [gym, setGym] = useState(false);
  const [hobby, setHobby] = useState(false);
  const [adult, setAdult] = useState(false);
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r =
        mode === "nuovo"
          ? await createProfile({ adult, study, gym, hobby, mainTime, weekly, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
          : await updateSchedule({ mainTime, weekly });
      setMessage(r?.error ? { error: r.error } : { ok: true });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      {mode === "nuovo" && (
        <fieldset>
          <legend className="mb-1 font-semibold">Cosa vuoi tenere sotto controllo?</legend>
          <p className="mb-3 text-base text-soft">Ogni cosa ha la sua serie. Puoi aggiungere il resto più avanti.</p>
          {(
            [
              ["Studio: esami, piano e verifiche", study, setStudy],
              ["Palestra: giorni fissi e allenamenti", gym, setGym],
              ["Hobby: ore a settimana o un traguardo", hobby, setHobby],
            ] as const
          ).map(([name, on, set]) => (
            <label key={name} className="flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="size-6 shrink-0 accent-[var(--fg)]" />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {study && (
        <>
          <Field label="A che ora inizi la sessione principale?" hint="È l'appuntamento fisso di ogni giorno. Il resto lo chiudi entro sera.">
            <input className="field" type="time" name="mainTime" required value={mainTime} onChange={(e) => setMainTime(e.target.value)} />
          </Field>
          <fieldset>
            <legend className="mb-1 font-semibold">Quanto puoi studiare ogni giorno?</legend>
            <p className="mb-4 text-base text-soft">È il totale della giornata: se hai più esami, le divido io. Metti ore vere, se menti qui il piano è finto.</p>
            <ul className="space-y-1">
              {DAYS.map((d, i) => (
                <li key={d}>
                  <label className="grid grid-cols-[5.5rem_1fr_5.25rem] items-center gap-2 sm:grid-cols-[6.5rem_1fr_5.5rem] sm:gap-3">
                    <span>{d}</span>
                    <input
                      type="range"
                      min={0}
                      max={480}
                      step={30}
                      value={weekly[i]}
                      aria-valuetext={formatMinutes(weekly[i]!)}
                      onChange={(e) => setWeekly(weekly.map((w, n) => (n === i ? Number(e.target.value) : w)))}
                      className="h-11 w-full accent-[var(--fg)]"
                    />
                    <span className="text-right font-semibold tabular-nums">{weekly[i] ? formatMinutes(weekly[i]!) : "niente"}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </>
      )}
      {mode === "nuovo" && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" required checked={adult} onChange={(e) => setAdult(e.target.checked)} className="size-6 shrink-0 accent-[var(--fg)]" />
          <span>Ho almeno 18 anni</span>
        </label>
      )}
      <Notice>{message.error}</Notice>
      {message.ok && mode === "modifica" && <Notice tone="done">Orari salvati e piano ricalcolato.</Notice>}
      <Button type="submit" busy={pending && "Salvo"}>
        {mode === "nuovo" ? "Continua" : "Salva gli orari"}
      </Button>
    </form>
  );
}
