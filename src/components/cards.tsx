"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createCard, deleteCard, updateCard } from "@/app/actions";
import { Line } from "./reading";
import { Button, Field, Notice } from "./ui";

const MAX_CARDS = 60;
const MAX_FRONT = 300;
const MAX_BACK = 1000;

export type TopicCardItem = { id: string; front: string; back: string };

export function TopicCards({ topicId, cards }: { topicId: string; cards: TopicCardItem[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function startEdit(c: TopicCardItem) {
    setError("");
    setConfirmDeleteId(null);
    setEditingId(c.id);
    setEditFront(c.front);
    setEditBack(c.back);
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    start(async () => {
      const r = await createCard({ topicId, front: newFront, back: newBack });
      if (r.error) return setError(r.error);
      setNewFront("");
      setNewBack("");
      setAdding(false);
      router.refresh();
    });
  }

  function handleUpdate(e: React.FormEvent, cardId: string) {
    e.preventDefault();
    setError("");
    start(async () => {
      const r = await updateCard(cardId, { front: editFront, back: editBack });
      if (r.error) return setError(r.error);
      setEditingId(null);
      router.refresh();
    });
  }

  function handleDelete(cardId: string) {
    if (confirmDeleteId !== cardId) {
      setConfirmDeleteId(cardId);
      return;
    }
    setError("");
    start(async () => {
      const r = await deleteCard(cardId);
      if (r.error) return setError(r.error);
      setConfirmDeleteId(null);
      if (editingId === cardId) setEditingId(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {cards.length === 0 ? (
        <p className="text-soft">Nessuna carta ancora. Puoi aggiungerne di tue: entrano subito nel ripasso.</p>
      ) : (
        <ul>
          {cards.map((c) => (
            <li key={c.id} className="border-t-2 border-line first:border-t-0">
              {editingId === c.id ? (
                <form onSubmit={(e) => handleUpdate(e, c.id)} className="space-y-3 py-4">
                  <Field label="Fronte" hint={`Massimo ${MAX_FRONT} caratteri.`}>
                    <textarea
                      className="field min-h-16 text-base"
                      required
                      maxLength={MAX_FRONT}
                      rows={2}
                      value={editFront}
                      onChange={(e) => setEditFront(e.target.value)}
                    />
                  </Field>
                  <Field label="Retro" hint={`Massimo ${MAX_BACK} caratteri.`}>
                    <textarea
                      className="field min-h-24 text-base"
                      required
                      maxLength={MAX_BACK}
                      rows={3}
                      value={editBack}
                      onChange={(e) => setEditBack(e.target.value)}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" kind="secondary" busy={pending && "Salvo"}>
                      Salva modifiche
                    </Button>
                    <Button type="button" kind="plain" disabled={pending} onClick={() => setEditingId(null)}>
                      Annulla
                    </Button>
                  </div>
                </form>
              ) : (
                <details className="py-3">
                  <summary className="min-h-11 text-lg leading-snug font-semibold">
                    <Line text={c.front} />
                  </summary>
                  <p className="mt-2">
                    <Line text={c.back} />
                  </p>
                  <div className="mt-3 flex flex-wrap gap-4">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => startEdit(c)}
                      className="min-h-11 font-semibold underline underline-offset-4 disabled:opacity-50"
                    >
                      Modifica
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleDelete(c.id)}
                      className={`min-h-11 font-semibold underline underline-offset-4 disabled:opacity-50 ${confirmDeleteId === c.id ? "text-alarm" : "text-soft"}`}
                    >
                      {confirmDeleteId === c.id ? "Tocca ancora per eliminare" : "Elimina"}
                    </button>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      <Notice>{error}</Notice>

      {cards.length >= MAX_CARDS ? (
        <p className="text-sm text-soft">Limite raggiunto: massimo {MAX_CARDS} carte per argomento.</p>
      ) : adding ? (
        <form onSubmit={handleCreate} className="space-y-3 border-t-2 border-line pt-4">
          <Field label="Fronte" hint="La domanda o il concetto da ricordare (max 300 caratteri).">
            <textarea
              className="field min-h-16 text-base"
              required
              maxLength={MAX_FRONT}
              rows={2}
              value={newFront}
              onChange={(e) => setNewFront(e.target.value)}
              placeholder="Es. Enunciato del teorema di Lagrange"
            />
          </Field>
          <Field label="Retro" hint="La risposta o la formula (max 1000 caratteri).">
            <textarea
              className="field min-h-24 text-base"
              required
              maxLength={MAX_BACK}
              rows={3}
              value={newBack}
              onChange={(e) => setNewBack(e.target.value)}
              placeholder="Scrivi la risposta che vuoi ricordare"
            />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" kind="secondary" busy={pending && "Salvo"}>
              Salva carta
            </Button>
            <Button
              type="button"
              kind="plain"
              disabled={pending}
              onClick={() => {
                setAdding(false);
                setError("");
              }}
            >
              Annulla
            </Button>
          </div>
        </form>
      ) : (
        <div className="pt-2">
          <Button type="button" kind="secondary" onClick={() => setAdding(true)}>
            Aggiungi una carta
          </Button>
        </div>
      )}
    </div>
  );
}

export function SaveWeakCard({
  topicId,
  front,
  back,
  savedInitially = false,
}: {
  topicId: string;
  front: string;
  back: string;
  savedInitially?: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(savedInitially);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  if (saved) {
    return <p className="mt-2 text-sm font-semibold text-done">Salvata nelle carte</p>;
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError("");
          start(async () => {
            const r = await createCard({
              topicId,
              front: front.trim().slice(0, MAX_FRONT),
              back: back.trim().slice(0, MAX_BACK),
              deduplicate: true,
            });
            if (r.error) return setError(r.error);
            setSaved(true);
            router.refresh();
          });
        }}
        className="min-h-11 font-semibold underline underline-offset-4 disabled:opacity-50"
      >
        {pending ? "Salvo..." : "Salva come carta"}
      </button>
      <Notice>{error}</Notice>
    </div>
  );
}
