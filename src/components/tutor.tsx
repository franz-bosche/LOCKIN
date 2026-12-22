"use client";
import { useRef, useState, type FormEvent } from "react";
import { Reading } from "./reading";
import { Button, Field, Notice } from "./ui";

type Message = { role: "user" | "assistant"; content: string };

export function Tutor({ topicId }: { topicId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    const history: Message[] = [...messages, { role: "user", content }];
    setMessages(history);
    setText("");
    setBusy(true);
    setError("");
    let answer = "";
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicId, messages: history.slice(-11).map((m) => ({ ...m, content: m.content.slice(0, 8000) })) }),
      });
      if (!response.ok || !response.body) throw new Error((await response.json().catch(() => null))?.error ?? "Il server non ha risposto. Riprova.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        answer += part.value;
        setMessages([...history, { role: "assistant", content: answer }]);
      }
    } catch (e) {
      setError(answer ? "La risposta si è interrotta." : (e as Error).message);
      if (!answer) {
        setMessages(messages);
        setText(content);
      }
    }
    setBusy(false);
    box.current?.focus();
  }

  return (
    <div>
      <div aria-live="polite" className="space-y-5">
        {messages.map((m, i) =>
          m.role === "user" ? (
            <p key={i} className="ml-8 bg-slab px-4 py-3 whitespace-pre-wrap">
              {m.content}
            </p>
          ) : (
            <Reading key={i} text={m.content} />
          ),
        )}
      </div>
      <form onSubmit={send} className="mt-6 space-y-3">
        <Field label="Cosa non ti è chiaro?">
          <textarea ref={box} className="field" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Spiegamelo con un esempio" />
        </Field>
        <Notice>{error}</Notice>
        <Button type="submit" kind="secondary" disabled={!text.trim()} busy={busy && "Sta rispondendo"}>
          Chiedi
        </Button>
      </form>
    </div>
  );
}
