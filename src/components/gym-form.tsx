"use client";
import { useState, useTransition, type FormEvent } from "react";
import { saveGym } from "@/app/actions";
import { Button, Field, Notice } from "./ui";

const DAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

export function GymForm({ initial, active, thenHobby = false }: { initial: { days: number[]; time: string; minutes: number }; active: boolean; thenHobby?: boolean }) {
  const [days, setDays] = useState(initial.days);
  const [time, setTime] = useState(initial.time);
  const [minutes, setMinutes] = useState(String(initial.minutes));
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveGym({ days, time, minutes: Number(minutes), thenHobby });
      setMessage(r?.error ? { error: r.error } : { ok: true });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <fieldset>
        <legend className="mb-1 font-semibold">In che giorni ti alleni?</legend>
        <p className="mb-3 text-base text-soft">Sceglili pensando alla settimana peggiore, non alla migliore.</p>
        <div className="grid grid-cols-2 gap-x-4">
          {DAYS.map((d, i) => (
            <label key={d} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={days.includes(i)}
                onChange={(e) => setDays(e.target.checked ? [...days, i] : days.filter((x) => x !== i))}
                className="size-6 shrink-0 accent-[var(--fg)]"
              />
              <span>{d}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="A che ora?">
        <input className="field" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <Field label="Quanti minuti dura?" hint="Per chiuderlo il timer deve arrivare almeno al 60%.">
        <input className="field" type="number" inputMode="numeric" min={20} max={180} required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </Field>
      <Notice>{message.error}</Notice>
      {message.ok && <Notice tone="done">Salvato.</Notice>}
      <Button type="submit" busy={pending && "Salvo"}>
        {active ? "Salva" : "Comincia"}
      </Button>
    </form>
  );
}
