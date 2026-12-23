"use client";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { Button, Field, Notice } from "./ui";

export function Login({ google, email }: { google: boolean; email: boolean }) {
  const [address, setAddress] = useState("");
  const [state, setState] = useState<"idle" | "google" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function withGoogle() {
    setState("google");
    setError("");
    const r = await authClient.signIn.social({ provider: "google", callbackURL: "/oggi", errorCallbackURL: "/?errore=accesso" });
    if (r.error) {
      setError("L'accesso con Google non è partito. Riprova.");
      setState("idle");
    }
  }

  async function withEmail(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");
    const r = await authClient.signIn.magicLink({ email: address, callbackURL: "/oggi", errorCallbackURL: "/?errore=link" });
    if (r.error) {
      setError(r.error.status === 429 ? "Troppi tentativi. Aspetta un minuto." : "Il link non è partito. Controlla l'indirizzo e riprova.");
      setState("idle");
    } else setState("sent");
  }

  if (state === "sent")
    return (
      <div className="space-y-4">
        <h2 className="heading">Controlla la posta</h2>
        <p>
          Il link è partito per <strong>{address}</strong>. Vale 15 minuti. Se non lo vedi, guarda nello spam.
        </p>
        <Button kind="plain" onClick={() => setState("idle")}>
          Cambia indirizzo
        </Button>
      </div>
    );

  return (
    <div className="space-y-6">
      <Notice>{error}</Notice>
      {google && (
        <Button onClick={withGoogle} busy={state === "google" && "Apro Google"}>
          Entra con Google
        </Button>
      )}
      {email && (
        <form onSubmit={withEmail} className="space-y-3">
          <Field label={google ? "Oppure con un link via email" : "La tua email"}>
            <input className="field" type="email" name="email" autoComplete="email" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="nome@esempio.it" />
          </Field>
          <Button type="submit" kind={google ? "secondary" : "primary"} busy={state === "sending" && "Invio il link"}>
            Mandami il link
          </Button>
        </form>
      )}
      {!google && !email && <Notice>L&apos;accesso non è ancora configurato.</Notice>}
    </div>
  );
}
