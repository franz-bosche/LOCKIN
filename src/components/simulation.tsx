"use client";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { postJson } from "@/lib/client";
import { Line } from "./reading";
import { Button, Notice } from "./ui";

const MemoLine = memo(Line);

type ClientQuestion = {
  topicId: string;
  topicTitle: string;
  question: string;
};

const clock = (s: number) => {
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  return `${mm}:${String(s % 60).padStart(2, "0")}`;
};

export function SimulationRunner({
  simulationId,
  status,
  remainingSeconds,
  initialRev,
  initialAnswers,
  questions,
}: {
  simulationId: string;
  status: "attiva" | "consegnata";
  remainingSeconds: number;
  initialRev: number;
  initialAnswers: string[];
  questions: ClientQuestion[];
}) {
  const router = useRouter();
  const [left, setLeft] = useState(remainingSeconds);
  const [answers, setAnswers] = useState(initialAnswers);
  const [locked, setLocked] = useState(status !== "attiva" || remainingSeconds <= 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const revRef = useRef(initialRev);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const draftKey = `lockin:sim:${simulationId}`;

  // Ripristina la bozza locale solo se è più recente di quella sul server (rev > initialRev), e la invia subito al server.
  useEffect(() => {
    if (status !== "attiva" || remainingSeconds <= 0) return;
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { rev?: unknown; answers?: unknown } | null;
      if (
        saved &&
        typeof saved.rev === "number" &&
        saved.rev > initialRev &&
        Array.isArray(saved.answers) &&
        saved.answers.length === questions.length
      ) {
        const localAnswers = saved.answers.map(String);
        revRef.current = saved.rev;
        setAnswers(localAnswers);
        void postJson("/api/simulazione/salva", { simulationId, answers: localAnswers, rev: saved.rev }).then((r) => {
          if (!r.error) setSavedNote("Risposte salvate.");
        });
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const grade = useCallback(
    async (withAnswers?: string[]) => {
      if (busy) return;
      setBusy(true);
      setLocked(true);
      setError("");
      if (timerRef.current) clearTimeout(timerRef.current);
      const r = await postJson("/api/ai/simulazione", {
        simulationId,
        ...(withAnswers ? { answers: withAnswers } : {}),
      });
      if (r.error) {
        setError(`${r.error} Le risposte restano in questa pagina: riprova la correzione.`);
        setBusy(false);
        return;
      }
      try {
        localStorage.removeItem(draftKey);
      } catch {}
      router.refresh();
    },
    [busy, draftKey, router, simulationId],
  );

  // Countdown senza pausa: allo scadere consegna automaticamente.
  useEffect(() => {
    if (locked) return;
    const origin = Date.now();
    const id = setInterval(() => {
      const nextLeft = Math.max(0, remainingSeconds - Math.floor((Date.now() - origin) / 1000));
      setLeft(nextLeft);
      if (nextLeft === 0 && !submittedRef.current) {
        submittedRef.current = true;
        clearInterval(id);
        void grade(answersRef.current);
      }
    }, 500);
    return () => clearInterval(id);
  }, [grade, locked, remainingSeconds]);

  // Se la pagina viene riaperta a tempo scaduto (o già consegnata), avvia subito la correzione di ciò che era salvato.
  useEffect(() => {
    if ((status === "consegnata" || remainingSeconds <= 0) && !submittedRef.current) {
      submittedRef.current = true;
      void grade();
    }
  }, [grade, remainingSeconds, status]);

  useEffect(() => () => void (timerRef.current && clearTimeout(timerRef.current)), []);

  function write(index: number, value: string) {
    if (locked) return;
    const next = answers.map((a, i) => (i === index ? value : a));
    const rev = ++revRef.current;
    setAnswers(next);
    setSavedNote("");
    try {
      localStorage.setItem(draftKey, JSON.stringify({ rev, answers: next }));
    } catch {}
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const r = await postJson("/api/simulazione/salva", { simulationId, answers: next, rev });
      if (!r.error) setSavedNote("Risposte salvate.");
    }, 700);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (locked || busy) return;
    submittedRef.current = true;
    void grade(answers);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      <section>
        <p className="text-soft">Tempo rimasto (45 min, senza pausa)</p>
        <p role="timer" aria-label="Tempo rimasto" className="text-[clamp(3.5rem,18vw,6rem)] leading-none font-black tracking-tight tabular-nums [font-stretch:65%]">
          {clock(left)}
        </p>
        {savedNote && !locked && <p className="mt-2 text-sm text-soft">{savedNote}</p>}
      </section>

      {questions.map((q, i) => (
        <div key={i} className="border-t-2 border-line pt-6">
          <p className="text-sm text-soft">
            Domanda {i + 1} di {questions.length} · {q.topicTitle}
          </p>
          <label htmlFor={`sim-q-${i}`} className="mt-2 mb-3 block text-lg font-semibold">
            <MemoLine text={q.question} />
          </label>
          <textarea
            id={`sim-q-${i}`}
            value={answers[i] ?? ""}
            disabled={locked}
            onChange={(e) => write(i, e.target.value)}
            rows={4}
            maxLength={4000}
            placeholder="Scrivi la tua risposta..."
            className="field min-h-28 text-base"
          />
        </div>
      ))}

      <div className="space-y-3">
        {!locked ? (
          <Button type="submit" busy={busy && "Correggo la simulazione"}>
            Consegna simulazione
          </Button>
        ) : (
          <Button type="button" busy={busy && "Correggo la simulazione"} onClick={() => void grade(answersRef.current)}>
            Riprova la correzione
          </Button>
        )}
        <Notice>{error}</Notice>
      </div>
    </form>
  );
}
