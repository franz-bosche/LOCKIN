"use client";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { addHobby, saveHobbyStages, setHobbyWeekly } from "@/app/actions";
import { postJson } from "@/lib/client";
import { parseStages } from "@/lib/hobby";
import { Button, ButtonLink, Field, Notice } from "./ui";

const minutesOf = (hours: string) => Math.round(Number(hours.replace(",", ".")) * 60);

export function HobbyForm({ min }: { min: string }) {
  const [kind, setKind] = useState<"ore" | "traguardo">("traguardo");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [deadline, setDeadline] = useState("");
  const [hours, setHours] = useState("3");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const withGoal = kind === "traguardo";

  return (
    <form
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError((await addHobby({ name, goal: withGoal ? goal : null, deadline: (withGoal && deadline) || null, weekly: minutesOf(hours) }))?.error ?? ""));
      }}
    >
      <Field label="Che hobby è?">
        <input className="field" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Chitarra" />
      </Field>
      <fieldset>
        <legend className="mb-2 font-semibold">Come vuoi portarlo avanti?</legend>
        {(
          [
            ["traguardo", "Ho un traguardo da raggiungere"],
            ["ore", "Voglio solo dedicargli delle ore"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="kind" checked={kind === value} onChange={() => setKind(value)} className="size-6 shrink-0 accent-[var(--fg)]" />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {withGoal && (
        <>
          <Field label="Dove vuoi arrivare?" hint="Qualcosa che, una volta fatto, si vede.">
            <textarea className="field" rows={2} required maxLength={300} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Suonare Wonderwall dall'inizio alla fine" />
          </Field>
          <Field label="Entro quando? (facoltativo)">
            <input className="field" type="date" min={min} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </Field>
        </>
      )}
      <Field label="Quante ore a settimana?" hint="Le fai nei giorni che vuoi, ma entro domenica. Vicino a un esame ne chiedo meno.">
        <input className="field" inputMode="decimal" required value={hours} onChange={(e) => setHours(e.target.value)} />
      </Field>
      <Notice>{error}</Notice>
      <Button type="submit" busy={pending && "Salvo"}>
        Comincia
      </Button>
    </form>
  );
}

export function WeeklyForm({ id, weekly }: { id: string; weekly: number }) {
  const [hours, setHours] = useState(String(Math.round((weekly / 60) * 100) / 100).replace(".", ","));
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await setHobbyWeekly(id, minutesOf(hours));
          setMessage(r.error ? { error: r.error } : { ok: true });
        });
      }}
    >
      <Field label="Ore a settimana">
        <input className="field" inputMode="decimal" required value={hours} onChange={(e) => setHours(e.target.value)} />
      </Field>
      <Notice>{message.error}</Notice>
      {message.ok && <Notice tone="done">Salvato.</Notice>}
      <Button type="submit" kind="secondary" busy={pending && "Salvo"}>
        Cambia le ore
      </Button>
    </form>
  );
}

export function StagesEditor({ id, initial, ai }: { id: string; initial: string; ai: boolean }) {
  const [text, setText] = useState(initial);
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  const editor = useRef<HTMLTextAreaElement>(null);
  const read = parseStages(text);

  async function create() {
    setBusy(true);
    setMessage({});
    const r = await postJson<{ text: string }>("/api/ai/tappe", { hobbyId: id, start: from });
    setBusy(false);
    if (r.error) return setMessage({ error: r.error });
    setText(r.data!.text);
    setMessage({ ok: "Ecco le tappe. Rileggile, correggi e salva." });
    editor.current?.focus();
    editor.current?.scrollIntoView({ block: "center" });
  }

  function save(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveHobbyStages(id, text);
      setMessage(r.error ? { error: r.error } : { ok: "Tappe salvate." });
    });
  }

  return (
    <div className="space-y-6">
      {ai ? (
        <div className="space-y-4">
          <Field label="Da dove parti?" hint="Va alla tua AI, che divide il traguardo in tappe.">
            <textarea className="field" rows={2} maxLength={500} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="So fare due accordi" />
          </Field>
          <Button kind={initial ? "secondary" : "primary"} busy={busy && "La tua AI sta dividendo il traguardo"} onClick={() => void create()}>
            Dividi in tappe
          </Button>
        </div>
      ) : (
        <div className="border-l-4 border-line pl-4">
          <p className="mb-3">Con la tua AI collegata, le tappe le propone lei.</p>
          <ButtonLink href="/collega" kind="secondary">
            Collega la tua AI
          </ButtonLink>
        </div>
      )}
      <form onSubmit={save} className="space-y-4">
        <Field label="Le tappe da fare" hint="Una per riga, in ordine, con le ore che pensi servano.">
          <textarea ref={editor} className="field" rows={8} maxLength={10_000} placeholder={"Suonare tre accordi senza fermarsi, 4 h\nSuonare la strofa a tempo, 6 h"} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {text.trim() && read.error && <p className="border-l-4 border-line pl-3">{read.error}</p>}
        <Notice>{message.error}</Notice>
        {message.ok && <Notice tone="done">{message.ok}</Notice>}
        <Button type="submit" kind={initial || !ai ? "primary" : "secondary"} disabled={Boolean(read.error) || busy} busy={pending && "Salvo"}>
          Salva le tappe
        </Button>
      </form>
    </div>
  );
}
