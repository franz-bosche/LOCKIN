"use client";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { saveGymSheet } from "@/app/actions";
import { postJson, shrinkPhoto } from "@/lib/client";
import { parseSheet } from "@/lib/gym";
import { EQUIPMENT, GOALS, LEVELS } from "@/lib/gym-options";
import { Button, ButtonLink, Field, Notice } from "./ui";

const EXAMPLE = "Giorno A\nPanca piana 4x8, recupero 2 minuti\nTrazioni 3xmax\nPlank 3x30s\n\nGiorno B\nSquat 4x6-8";

function Choice({ label, options, value, onChange }: { label: string; options: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </Field>
  );
}

export function SheetEditor({ initial, ai, days, minutes }: { initial: string; ai: boolean; days: number; minutes: number }) {
  const [text, setText] = useState(initial);
  const [form, setForm] = useState<{ goal: string; level: string; equipment: string; injuries: string }>({
    goal: GOALS[0],
    level: LEVELS[0],
    equipment: EQUIPMENT[0],
    injuries: "",
  });
  const [busy, setBusy] = useState<"foto" | "crea" | null>(null);
  const [aiError, setAiError] = useState("");
  const [arrived, setArrived] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const photos = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const read = parseSheet(text);

  async function askAi(kind: "foto" | "crea", body: () => Promise<unknown>) {
    setBusy(kind);
    setAiError("");
    setArrived(false);
    try {
      const r = await postJson<{ text: string }>("/api/ai/scheda", await body());
      if (r.error) throw new Error(r.error);
      setText(r.data!.text);
      setArrived(true);
      editor.current?.focus();
      editor.current?.scrollIntoView({ block: "center" });
    } catch (e) {
      setAiError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    start(async () => setError((await saveGymSheet(text))?.error ?? ""));
  }

  return (
    <div className="space-y-10">
      {ai ? (
        <section className="space-y-5">
          <details className="border-2 border-line bg-slab p-4">
            <summary className="min-h-11 cursor-pointer content-center font-semibold">Falla creare alla tua AI</summary>
            <div className="mt-4 space-y-5">
              <p className="text-soft">
                {days === 1 ? "Un allenamento" : `${days} allenamenti`} a settimana da {minutes} minuti, come hai scelto.
              </p>
              <Choice label="Cosa vuoi ottenere?" options={GOALS} value={form.goal} onChange={(goal) => setForm({ ...form, goal })} />
              <Choice label="Quanta palestra hai fatto?" options={LEVELS} value={form.level} onChange={(level) => setForm({ ...form, level })} />
              <Choice label="Cosa hai a disposizione?" options={EQUIPMENT} value={form.equipment} onChange={(equipment) => setForm({ ...form, equipment })} />
              <Field label="Dolori o infortuni?" hint="Va alla tua AI per scegliere gli esercizi. Noi non lo salviamo.">
                <textarea className="field" rows={2} maxLength={500} value={form.injuries} onChange={(e) => setForm({ ...form, injuries: e.target.value })} />
              </Field>
              <p className="border-l-4 border-line pl-3">L&apos;AI non ti vede e non sostituisce un istruttore. Con un infortunio, chiedi prima a un medico. Se senti dolore, fermati.</p>
              <Button disabled={Boolean(busy)} busy={busy === "crea" && "La tua AI sta scrivendo la scheda"} onClick={() => void askAi("crea", async () => form)}>
                Crea la scheda
              </Button>
            </div>
          </details>
          <div>
            <input
              ref={photos}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Foto della scheda"
              tabIndex={-1}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])].slice(0, 4);
                e.target.value = "";
                if (files.length) void askAi("foto", async () => ({ images: await Promise.all(files.map(shrinkPhoto)) }));
              }}
            />
            <Button kind="secondary" disabled={Boolean(busy)} busy={busy === "foto" && "La tua AI sta leggendo"} onClick={() => photos.current?.click()}>
              Ho la scheda in foto
            </Button>
          </div>
          <Notice>{aiError}</Notice>
        </section>
      ) : (
        <section className="border-l-4 border-line pl-4">
          <p className="mb-3">Con la tua AI collegata, la scheda può crearla lei o leggerla da una foto.</p>
          <ButtonLink href="/collega" kind="secondary">
            Collega la tua AI
          </ButtonLink>
        </section>
      )}

      <form onSubmit={save} className="space-y-5">
        {arrived && <Notice tone="done">Ecco la scheda. Rileggila, correggi quello che non torna e salva.</Notice>}
        <Field label="La tua scheda" hint="Un titolo per ogni allenamento, poi una riga per esercizio con serie x ripetizioni.">
          <textarea ref={editor} className="field" rows={12} maxLength={10_000} placeholder={EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {text.trim() && (read.error ? <p className="border-l-4 border-line pl-3">{read.error}</p> : <p className="text-soft">{read.workouts.map((w) => `${w.name}: ${w.exercises.length} ${w.exercises.length === 1 ? "esercizio" : "esercizi"}`).join(". ")}.</p>)}
        <Notice>{error}</Notice>
        <Button type="submit" disabled={Boolean(read.error) || Boolean(busy)} busy={pending && "Salvo"}>
          Salva la scheda
        </Button>
      </form>
    </div>
  );
}
