"use client";
import { useState, useTransition } from "react";
import { beginSession } from "@/app/actions";
import { Button, Notice } from "./ui";

export function StartButton({ taskId, label, kind = "primary", describe }: { taskId: string; label: string; kind?: "primary" | "secondary"; describe?: string }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <Button
        kind={kind}
        aria-label={describe ? `${label}: ${describe}` : undefined}
        busy={pending && "Apro"}
        onClick={() =>
          start(async () => {
            const r = await beginSession(taskId);
            setError(r?.error ?? "");
          })
        }
      >
        {label}
      </Button>
      <Notice>{error}</Notice>
    </>
  );
}
