"use client";
import { useState, useTransition, type FormEvent } from "react";
import { connectKey } from "@/app/actions";
import { guessProvider, PROVIDERS, type Provider } from "@/lib/ai/providers";
import { Button, ButtonLink, Field, Notice } from "./ui";

export function AiConnect() {
  const [provider, setProvider] = useState<Provider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<string>(PROVIDERS.openai.model);
  const [message, setMessage] = useState<{ error?: string; ok?: boolean }>({});
  const [pending, start] = useTransition();

  function choose(p: Provider) {
    setProvider(p);
    setModel(PROVIDERS[p].model);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await connectKey({ provider, apiKey, model });
      setMessage(r.error ? { error: r.error } : { ok: true });
      if (!r.error) setApiKey("");
    });
  }

  return (
    <div className="space-y-8">
      <section className="border-l-4 border-fg bg-slab p-4">
        <h2 className="heading mb-3">Prima leggi qui</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Lock In non ha una sua AI: usa la tua.</strong> Senza, non può preparare riassunti né correggerti.
          </li>
          <li>
            <strong>Le richieste sono a carico tuo.</strong> Consumano il limite gratuito o il credito del tuo account. Se paghi, imposta un tetto di spesa sul sito della tua AI.
          </li>
          <li>
            <strong>La chiave resta tua.</strong> La salviamo cifrata e nessuna pagina la mostra. La scolleghi quando vuoi da Impostazioni.
          </li>
          <li>
            <strong>I tuoi materiali vanno a quella AI.</strong> Alcuni modelli gratuiti possono usarli per addestrarsi: niente di riservato.
          </li>
          <li>
            <strong>L&apos;AI può sbagliare.</strong> Se qualcosa non torna, vale quello che c&apos;è scritto sulle tue dispense.
          </li>
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="heading">In un clic, anche gratis</h2>
        <p>OpenRouter ti dà ChatGPT, Claude, Gemini e altri con un solo account. Con i modelli gratuiti hai circa 50 richieste al giorno: bastano per studiare.</p>
        <ButtonLink href="/api/ai/openrouter/start" external>
          Collega OpenRouter
        </ButtonLink>
      </section>
      <details className="border-t-2 border-line pt-4">
        <summary className="min-h-11 text-lg font-semibold">Ho già una chiave API</summary>
        <form onSubmit={submit} className="mt-4 space-y-5">
          <p className="text-soft">La chiave API non è l&apos;abbonamento: ChatGPT Plus e Claude Pro non bastano, serve un account da sviluppatore con credito.</p>
          <Field label="AI">
            <select
              className="field"
              value={provider}
              onChange={(e) => choose(e.target.value as Provider)}
            >
              {Object.entries(PROVIDERS).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chiave">
            <input
              className="field"
              type="password"
              autoComplete="off"
              required
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                const guess = guessProvider(e.target.value);
                if (guess && guess !== provider) choose(guess);
              }}
            />
          </Field>
          <a className="inline-flex min-h-11 items-center underline underline-offset-4" href={PROVIDERS[provider].keyUrl} target="_blank" rel="noreferrer">
            Crea una chiave
          </a>
          <Field label="Modello" hint="Quello proposto va bene. Cambialo solo se sai cosa stai facendo.">
            <input className="field" required value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Notice>{message.error}</Notice>
          {message.ok && <Notice tone="done">AI collegata.</Notice>}
          <Button type="submit" busy={pending && "Provo la chiave"}>
            Collega questa chiave
          </Button>
        </form>
      </details>
    </div>
  );
}
