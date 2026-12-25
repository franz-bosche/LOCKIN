"use client";
import { useState, useTransition } from "react";
import { reviewCard } from "@/app/actions";
import { Line } from "./reading";
import { Button, ButtonLink, Notice } from "./ui";

const GRADES = [
  { id: "again", label: "Non la sapevo" },
  { id: "hard", label: "A fatica" },
  { id: "good", label: "La sapevo" },
  { id: "easy", label: "Facile" },
] as const;

export function Review({
  cards,
  examId,
  examName,
  extra = false,
}: {
  cards: { id: string; front: string; back: string; topic: string; examName?: string }[];
  examId?: string;
  examName?: string;
  extra?: boolean;
}) {
  const [queue, setQueue] = useState(cards);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const card = queue[0];

  if (!card)
    return (
      <>
        <h1 className="title mb-4">Ripasso finito</h1>
        <p className="mb-8 text-soft">
          {extra && examName
            ? `Hai ripassato tutte le carte pronte di ${examName}. Le scadenze si sono aggiornate da sole.`
            : "Le carte sbagliate tornano presto, le altre tra qualche giorno."}
        </p>
        <div className="flex flex-wrap gap-3">
          {examId && examName && (
            <ButtonLink href={`/esami/${examId}`} kind="secondary">
              Torna a {examName}
            </ButtonLink>
          )}
          <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
        </div>
      </>
    );

  return (
    <>
      <h1 className="heading">{queue.length === 1 ? "L'ultima" : `${queue.length} carte`}</h1>
      <p className="mb-10 text-soft">
        {!examId && card.examName ? `${card.examName} · ${card.topic}` : card.topic}
      </p>
      <div aria-live="polite">
        <p className="text-3xl leading-tight font-extrabold [font-stretch:80%]">
          <Line text={card.front} />
        </p>
        {open && (
          <p className="mt-6 border-t-2 border-line pt-6 text-xl">
            <Line text={card.back} />
          </p>
        )}
      </div>
      <div className="mt-10 space-y-3">
        {!open ? (
          <Button onClick={() => setOpen(true)}>Mostra la risposta</Button>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {GRADES.map((g) => (
              <Button
                key={g.id}
                kind="secondary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await reviewCard(card.id, g.id);
                    if (r.error) return setError(r.error);
                    setError("");
                    setOpen(false);
                    // Se non la sapevi, la rivedi prima di uscire.
                    setQueue(g.id === "again" ? [...queue.slice(1), card] : queue.slice(1));
                  })
                }
              >
                {g.label}
              </Button>
            ))}
          </div>
        )}
        <Notice>{error}</Notice>
      </div>
    </>
  );
}
