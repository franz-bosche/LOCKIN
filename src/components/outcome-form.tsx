"use client";
import { useState, useTransition } from "react";
import { addPastExam, saveOutcome } from "@/app/actions";
import { formatAverage, MAX_CFU, parseResult, RESULTS, summarize, type Passed } from "@/lib/libretto";
import { Button, Field, Notice } from "./ui";

function ResultFields({ result, cfu, onResult, onCfu }: { result: string; cfu: string; onResult: (v: string) => void; onCfu: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 items-start gap-4">
      <Field label="Voto">
        <select className="field" required value={result} onChange={(e) => onResult(e.target.value)}>
          <option value="" disabled>
            Scegli
          </option>
          {RESULTS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="CFU">
        <input className="field" type="number" inputMode="numeric" required min={1} max={MAX_CFU} step={1} value={cfu} onChange={(e) => onCfu(e.target.value)} />
      </Field>
    </div>
  );
}

export function OutcomeForm({ examId, result: initial = "", cfu: initialCfu }: { examId: string; result?: string; cfu?: number | null }) {
  const [result, setResult] = useState(initial);
  const [cfu, setCfu] = useState(initialCfu ? String(initialCfu) : "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError((await saveOutcome(examId, { result, cfu: Number(cfu) })).error ?? ""));
      }}
    >
      <ResultFields result={result} cfu={cfu} onResult={setResult} onCfu={setCfu} />
      <Notice>{error}</Notice>
      <Button type="submit" kind={initial ? "secondary" : "primary"} busy={pending && "Salvo"}>
        {initial ? "Correggi" : "Metti nel libretto"}
      </Button>
    </form>
  );
}

export function PastExamForm({ today }: { today: string }) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [result, setResult] = useState("");
  const [cfu, setCfu] = useState("");
  const [message, setMessage] = useState<{ error?: string; added?: string }>({});
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addPastExam({ name, date, result, cfu: Number(cfu) });
          if (r.error) return setMessage({ error: r.error });
          setMessage({ added: name.trim() });
          setName("");
          setResult("");
          setCfu("");
        });
      }}
    >
      <Field label="Nome dell'esame">
        <input className="field" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Quando l'hai dato">
        <input className="field" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <ResultFields result={result} cfu={cfu} onResult={setResult} onCfu={setCfu} />
      <Notice>{message.error}</Notice>
      {message.added && <Notice tone="done">{message.added} è nel libretto.</Notice>}
      <Button type="submit" kind="secondary" busy={pending && "Aggiungo"}>
        Aggiungi al libretto
      </Button>
    </form>
  );
}

/** Quanto sposta la media il prossimo esame. Non salva niente. */
export function WhatIf({ exams }: { exams: Passed[] }) {
  const [result, setResult] = useState("");
  const [cfu, setCfu] = useState("");
  const parsed = parseResult(result);
  const credits = Number(cfu);
  const valid = parsed && Number.isInteger(credits) && credits >= 1 && credits <= MAX_CFU;
  const next = valid ? summarize([...exams, { ...parsed, cfu: credits }]) : null;
  return (
    <div className="space-y-4">
      <ResultFields result={result} cfu={cfu} onResult={setResult} onCfu={setCfu} />
      <p role="status" className="font-semibold">
        {next ? `La media diventa ${formatAverage(next.weighted)}, cioè ${formatAverage(next.degree, 1)} su 110.` : "Scegli voto e CFU per vedere la media nuova."}
      </p>
    </div>
  );
}
