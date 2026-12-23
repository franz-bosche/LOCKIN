"use client";
import { useState, useTransition } from "react";
import { deleteAccount, setEmailReminders, startPause, updateModel } from "@/app/actions";
import { Button, Field, Notice } from "./ui";

export function ModelForm({ model: initialModel, vision: initialVision }: { model: string; vision: boolean }) {
  const [model, setModel] = useState(initialModel);
  const [vision, setVision] = useState(initialVision);
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateModel({ model, vision });
          setMessage(r.error ? { error: r.error } : { ok: true });
        });
      }}
    >
      <Field label="Modello">
        <input className="field" required value={model} onChange={(e) => setModel(e.target.value)} />
      </Field>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={vision} onChange={(e) => setVision(e.target.checked)} className="size-6 shrink-0 accent-[var(--fg)]" />
        <span>Questo modello sa leggere le foto</span>
      </label>
      <Notice>{message.error}</Notice>
      {message.ok && <Notice tone="done">Modello salvato.</Notice>}
      <Button type="submit" kind="secondary" busy={pending && "Salvo"}>
        Salva il modello
      </Button>
    </form>
  );
}

export function EmailToggle({ on }: { on: boolean }) {
  const [checked, setChecked] = useState(on);
  const [error, setError] = useState("");
  const [, start] = useTransition();
  return (
    <div className="space-y-2">
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          checked={checked}
          className="size-6 shrink-0 accent-[var(--fg)]"
          onChange={(e) => {
            const next = e.target.checked;
            setChecked(next);
            setError("");
            start(async () => {
              const r = await setEmailReminders(next);
              if (r.error) {
                setChecked(!next);
                setError(r.error);
              }
            });
          }}
        />
        <span>Scrivimi anche via email se la sera manca qualcosa o se salto</span>
      </label>
      <Notice>{error}</Notice>
    </div>
  );
}

export function PauseForm() {
  const [days, setDays] = useState("2");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError((await startPause(Number(days))).error ?? ""));
      }}
    >
      <Field label="Per quanti giorni, da oggi?">
        <input className="field" type="number" inputMode="numeric" min={1} max={14} required value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
      <Notice>{error}</Notice>
      <Button type="submit" kind="secondary" busy={pending && "Un attimo"}>
        Mettiti in pausa
      </Button>
    </form>
  );
}

export function DeleteAccount() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <details>
      <summary className="min-h-11 font-semibold">Elimina il mio account</summary>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => setError((await deleteAccount(text))?.error ?? ""));
        }}
      >
        <p>Cancello subito esami, materiali, risposte e chiave AI. Non si torna indietro.</p>
        <Field label="Scrivi elimina per confermare">
          <input className="field" autoComplete="off" required value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Notice>{error}</Notice>
        <Button type="submit" kind="secondary" busy={pending && "Elimino"}>
          Elimina tutto
        </Button>
      </form>
    </details>
  );
}
