"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { explainSkip } from "@/app/actions";
import { Button, Notice } from "./ui";

const REASONS = [
  { id: "voglia", label: "Non avevo voglia" },
  { id: "tempo", label: "Non ho avuto tempo" },
  { id: "difficile", label: "Era troppo difficile" },
  { id: "male", label: "Stavo male" },
] as const;

const REPLIES: Record<(typeof REASONS)[number]["id"], string> = {
  voglia: "La voglia non è un requisito. Gli esami si danno anche senza. Comincia con dieci minuti e il resto viene dietro.",
  tempo: "Le ore del piano le hai scelte tu. O erano finte, e allora cambiale nelle impostazioni, o il tempo è andato altrove. Decidi quale delle due.",
  difficile: "Difficile non vuol dire da saltare. Apri l'argomento, chiedi una spiegazione e riparti da dove ti sei perso.",
  male: "",
};

export function SkipAnswer({ day, title }: { day: string; title: string }) {
  const router = useRouter();
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  if (reply)
    return (
      <section role="status">
        <p className="heading mb-6">{reply}</p>
        <Button onClick={() => router.refresh()}>Fammi vedere oggi</Button>
      </section>
    );

  return (
    <section>
      <h1 className="title mb-4">{title}</h1>
      <p className="mb-8 max-w-[46ch] text-lg">La serie è a zero e quello che mancava ora è il primo impegno di oggi. Le tue ore restano quelle: ho accorciato gli argomenti per farci stare anche l&apos;arretrato, e quello che non entra passa ai giorni dopo. Perché è successo?</p>
      <div className="space-y-3">
        {REASONS.map((r) => (
          <Button
            key={r.id}
            kind="secondary"
            className="w-full"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await explainSkip(day, r.id);
                if (result.error) setError(result.error);
                else
                  setReply(
                    r.id !== "male"
                      ? REPLIES[r.id]
                      : result.restored
                        ? "Allora non è un salto. Ti ho ridato la serie. Se non stai ancora bene, mettiti in pausa dalle impostazioni: gli impegni aspettano."
                        : "Prenditi il tempo che serve e mettiti in pausa dalle impostazioni. La serie però l'ho già salvata due volte questo mese: stavolta riparte da zero.",
                  );
              })
            }
          >
            {r.label}
          </Button>
        ))}
      </div>
      <div className="mt-4">
        <Notice>{error}</Notice>
      </div>
    </section>
  );
}
