"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { postJson, readPdf, shrinkPhoto } from "@/lib/client";
import { Button, Notice } from "./ui";

const chunk = <T,>(items: T[], n: number) => Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, i * n + n));
const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isText = (f: File) => /^text\//.test(f.type) || /\.(txt|md)$/i.test(f.name);

export function Uploader({ examId, connected }: { examId: string; connected: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  async function save(name: string, kind: "pdf" | "foto" | "testo", pages: string[]) {
    const r = await postJson("/api/materiali", { examId, name, kind, pages });
    if (r.error) throw new Error(r.error);
  }

  async function upload(files: File[]) {
    const problems: string[] = [];
    const photos: File[] = [];
    for (const file of files) {
      try {
        if (isPdf(file)) {
          let pages: string[];
          try {
            pages = await readPdf(file, (n, total) => setStatus(`Leggo ${file.name}: pagina ${n} di ${total}`));
          } catch {
            throw new Error("Il PDF è protetto o rovinato e non si apre.");
          }
          if (!pages.length || pages.join("").length < pages.length * 20) throw new Error("È una scansione senza testo. Carica le foto delle pagine che ti servono.");
          await save(file.name, "pdf", pages);
        } else if (isText(file)) {
          setStatus(`Leggo ${file.name}`);
          const text = await file.text();
          const pages = text.match(/[\s\S]{1,3000}/g) ?? [];
          if (!pages.some((p) => p.trim())) throw new Error("In questo file non c'è testo da leggere.");
          await save(file.name, "testo", pages);
        } else if (file.type.startsWith("image/")) photos.push(file);
        else throw new Error("Formato non supportato. Usa PDF, foto o testo.");
      } catch (e) {
        problems.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (photos.length) {
      try {
        if (!connected) throw new Error("per leggere le foto serve la tua AI. Collegala prima.");
        const pages: string[] = [];
        for (const group of chunk(photos, 4)) {
          setStatus(`La tua AI legge le foto: ${pages.length + 1} di ${photos.length}`);
          const r = await postJson<{ pages: string[] }>("/api/ai/foto", { images: await Promise.all(group.map(shrinkPhoto)) });
          if (!r.data) throw new Error(r.error);
          pages.push(...r.data.pages);
        }
        await save(photos.length === 1 ? photos[0]!.name : `Appunti, ${photos.length} foto`, "foto", pages);
      } catch (e) {
        problems.push(`Foto: ${(e as Error).message}`);
      }
    }
    setErrors(problems);
    setStatus("");
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,.pdf,image/*,.txt,.md"
        className="sr-only"
        aria-label="Materiali"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) void upload(files);
        }}
      />
      <Button kind="secondary" className="w-full" busy={status} onClick={() => input.current?.click()}>
        Carica PDF o foto degli appunti
      </Button>
      {errors.map((e) => (
        <Notice key={e}>{e}</Notice>
      ))}
    </div>
  );
}

export function MakePlan({ examId, label }: { examId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="space-y-3">
      <Button
        busy={busy && "La tua AI sta dividendo gli argomenti"}
        onClick={async () => {
          setBusy(true);
          setError("");
          const r = await postJson("/api/ai/argomenti", { examId });
          setBusy(false);
          if (r.error) setError(r.error);
          else router.refresh();
        }}
      >
        {label}
      </Button>
      <Notice>{error}</Notice>
    </div>
  );
}
