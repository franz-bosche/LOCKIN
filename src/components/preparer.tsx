"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/client";
import { Button, Notice } from "./ui";

/** Prepara gli argomenti uno alla volta appena la pagina si apre. Si ferma al primo errore per non sprecare richieste. */
export function Preparer({ topics, auto = true }: { topics: { id: string; title: string }[]; auto?: boolean }) {
  const router = useRouter();
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const running = useRef(false);

  async function run() {
    if (running.current) return;
    running.current = true;
    setError("");
    for (const t of topics) {
      setCurrent(t.title);
      const r = await postJson("/api/ai/prepara", { topicId: t.id });
      if (r.error) {
        setError(r.error);
        break;
      }
      router.refresh();
    }
    setCurrent(null);
    running.current = false;
  }

  const key = topics.map((t) => t.id).join();
  useEffect(() => {
    if (auto && key) void run();
    // La lista si accorcia a ogni refresh: riparte solo se compaiono argomenti nuovi e nessuno è in corso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (current)
    return (
      <p role="status" className="border-l-4 border-line pl-3 text-soft">
        La tua AI sta preparando: <strong className="text-fg">{current}</strong>. Può volerci un minuto.
      </p>
    );
  if (!topics.length) return null;
  return (
    <div className="space-y-3">
      <Notice>{error}</Notice>
      {(error || !auto) && (
        <Button kind="secondary" onClick={run}>
          {error ? "Riprova a preparare" : "Prepara il materiale"}
        </Button>
      )}
    </div>
  );
}
