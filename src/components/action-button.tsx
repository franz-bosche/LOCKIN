"use client";
import { useState, useTransition, type ReactNode } from "react";
import type { Result } from "@/app/actions";
import { Button, Notice } from "./ui";

/** Bottone che esegue un'azione del server e mostra l'errore. Con `confirm` chiede un secondo tocco. */
export function ActionButton({
  action,
  children,
  kind,
  confirm,
  done,
  className,
}: {
  action: () => Promise<Result | void>;
  children: ReactNode;
  kind?: "primary" | "secondary" | "plain";
  confirm?: string;
  done?: string;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ error?: string; ok?: boolean; note?: string }>({});
  const [pending, start] = useTransition();
  return (
    <>
      <Button
        kind={kind}
        className={className}
        busy={pending && "Un attimo"}
        onBlur={() => setAsking(false)}
        onClick={() => {
          if (confirm && !asking) return setAsking(true);
          setAsking(false);
          start(async () => {
            const r = await action();
            setResult(r?.error ? { error: r.error } : { ok: true, note: r?.note });
          });
        }}
      >
        {asking ? confirm : children}
      </Button>
      {result.error && <Notice>{result.error}</Notice>}
      {result.ok && (result.note ?? done) && <Notice tone="done">{result.note ?? done}</Notice>}
    </>
  );
}
