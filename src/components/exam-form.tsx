"use client";
import { useState, useTransition } from "react";
import { createExam, moveExam } from "@/app/actions";
import { Button, Field, Notice } from "./ui";

export function ExamForm({ min }: { min: string }) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError((await createExam({ name, date }))?.error ?? ""));
      }}
    >
      <Field label="Che esame è?">
        <input className="field" name="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Diritto privato" />
      </Field>
      <Field label="Quando lo dai?" hint="La data dell'appello. Se slitta, la sposti e il piano si rifà.">
        <input className="field" type="date" name="date" required min={min} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Notice>{error}</Notice>
      <Button type="submit" busy={pending && "Creo l'esame"}>
        Aggiungi e carica i materiali
      </Button>
    </form>
  );
}

export function MoveExam({ examId, date: initial, min, label = "Data dell'esame", action = "Sposta l'esame" }: { examId: string; date: string; min: string; label?: string; action?: string }) {
  const [date, setDate] = useState(initial);
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await moveExam(examId, date);
          setMessage(r.error ? { error: r.error } : { ok: true });
        });
      }}
    >
      <Field label={label}>
        <input className="field" type="date" required min={min} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Notice>{message.error}</Notice>
      {message.ok && <Notice tone="done">Data spostata e piano ricalcolato.</Notice>}
      <Button type="submit" kind="secondary" disabled={date === initial} busy={pending && "Ricalcolo"}>
        {action}
      </Button>
    </form>
  );
}
