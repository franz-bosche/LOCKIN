"use client";
import { useState, useTransition, type FormEvent } from "react";
import { logSet, undoSet } from "@/app/actions";
import { isTimed, setText, type LoggedExercise, type LoggedSet } from "@/lib/gym";
import { Button, Notice } from "./ui";

/** Un esercizio mentre lo fai: si parte dai pesi dell'ultima volta, poi restano quelli dell'ultima serie. */
export function SetLogger({ id, index, exercise: e, last }: { id: string; index: number; exercise: LoggedExercise; last: LoggedSet[] }) {
  const from = e.done.at(-1) ?? last[0];
  const [kg, setKg] = useState(from ? String(from.kg).replace(".", ",") : "");
  const [reps, setReps] = useState(from ? String(from.reps) : (/^\d+/.exec(e.reps)?.[0] ?? ""));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const n = e.done.length;
  const complete = n >= e.sets;

  const run = (action: () => Promise<{ error?: string }>) =>
    start(async () => {
      try {
        setError((await action()).error ?? "");
      } catch {
        setError("Sei senza rete. Non è stata salvata: riprova.");
      }
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    run(() => logSet(id, index, n, { kg: kg.trim() ? Number(kg.replace(",", ".")) : 0, reps: reps.trim() ? Number(reps) : 0 }));
  }

  return (
    <li className="border-t-2 border-line py-6">
      <h2 className={`heading ${complete ? "text-done" : ""}`}>{e.name}</h2>
      <p className="mt-1">
        {e.sets} serie da {e.reps}
        {e.note && `, ${e.note}`}
      </p>
      {last.length > 0 && <p className="mt-1 text-soft">Ultima volta: {last.map((s) => setText(s, e.reps)).join(", ")}</p>}
      {n > 0 && (
        <ol className="mt-3 space-y-1">
          {e.done.map((s, i) => (
            <li key={i} className="font-semibold text-done">
              Serie {i + 1}: {setText(s, e.reps)}
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={submit} aria-label={e.name} className="mt-4 space-y-3">
        {!complete && (
          <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1 block text-base text-soft">Peso in kg</span>
                <input className="field" inputMode="decimal" placeholder="Corpo libero" value={kg} onChange={(x) => setKg(x.target.value)} />
              </label>
              <label>
                <span className="mb-1 block text-base text-soft">{isTimed(e.reps) ? "Secondi" : "Ripetizioni"}</span>
                <input className="field" inputMode="numeric" value={reps} onChange={(x) => setReps(x.target.value)} />
              </label>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {!complete && (
            <Button type="submit" kind="secondary" busy={pending && "Segno"}>
              Segna la serie {n + 1} di {e.sets}
            </Button>
          )}
          {n > 0 && (
            <Button kind="plain" disabled={pending} onClick={() => run(() => undoSet(id, index, n))}>
              Togli l&apos;ultima
            </Button>
          )}
        </div>
        <Notice>{error}</Notice>
      </form>
    </li>
  );
}
