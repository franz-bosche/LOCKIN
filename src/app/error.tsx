"use client";
import { Button, Page } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Page>
      <h1 className="title mb-4">Si è rotto qualcosa</h1>
      <p className="mb-8 text-soft">Colpa nostra, non tua. I tuoi dati sono al sicuro.</p>
      <Button onClick={reset}>Riprova</Button>
    </Page>
  );
}
