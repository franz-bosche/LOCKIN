"use client";
import { useRouter } from "next/navigation";
import { memo, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { endHobbySession, endTimer, endWorkout, toggleHobby, toggleTimer, toggleWorkout } from "@/app/actions";
import { postJson, shrinkPhoto } from "@/lib/client";
import { Line } from "./reading";
import { Button, Notice } from "./ui";

const MemoLine = memo(Line);

const clock = (s: number) => {
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s % 60).padStart(2, "0")}`;
};

type TimerProps = {
  seconds: number;
  running: boolean;
  required: number;
  label: string;
  /** Cosa dire quando gira: con i minuti che mancano, oppure senza se il minimo è fatto. */
  status: (missing: string | null) => string;
  finish: string;
  blocked?: boolean;
  onFinish: () => Promise<{ error?: string }>;
  onToggle: () => Promise<{ error?: string }>;
};

export function Timer({ sessionId, ready, ...rest }: { sessionId: string; seconds: number; running: boolean; required: number; ready: boolean }) {
  return (
    <Clock
      {...rest}
      label="Tempo di studio"
      finish="Ho finito, interrogami"
      blocked={!ready}
      status={(missing) =>
        missing
          ? `Ancora ${missing} prima della verifica. Niente altre app.`
          : !ready
            ? "Il minimo è fatto, ma le domande non sono pronte. Prepara il materiale qui sotto."
            : "Il minimo è fatto. Continua finché serve, poi verifica."
      }
      onFinish={() => endTimer(sessionId)}
      onToggle={() => toggleTimer(sessionId, !rest.running)}
    />
  );
}

export function WorkoutTimer({ id, missingSets, ...rest }: { id: string; seconds: number; running: boolean; required: number; missingSets: number }) {
  const sets = missingSets === 1 ? "manca una serie da segnare" : `mancano ${missingSets} serie da segnare`;
  return (
    <Clock
      {...rest}
      label="Tempo di allenamento"
      finish="Ho finito"
      blocked={missingSets > 0}
      status={(missing) =>
        missing
          ? `Ancora ${missing} prima di poterlo chiudere${missingSets ? `, e ${sets}` : ""}.`
          : missingSets
            ? `Il tempo c'è, ma ${sets}.`
            : "Il minimo è fatto. Finisci quello che hai iniziato, poi chiudi."
      }
      onFinish={() => endWorkout(id)}
      onToggle={() => toggleWorkout(id, !rest.running)}
    />
  );
}

export function HobbyTimer({ id, missing, ...rest }: { id: string; seconds: number; running: boolean; /** Quanto manca alla settimana, già scritto. */ missing: string | null }) {
  return (
    <Clock
      {...rest}
      required={0}
      label="Tempo dell'hobby"
      finish="Ho finito per oggi"
      status={() => (missing ? `Quando hai iniziato mancavano ${missing} alla settimana.` : "La settimana è già a posto. Questo è in più.")}
      onFinish={() => endHobbySession(id)}
      onToggle={() => toggleHobby(id, !rest.running)}
    />
  );
}

function Clock({ seconds, running, required, label, status, finish, blocked = false, onFinish, onToggle }: TimerProps) {
  const [now, setNow] = useState(seconds);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  // Il conto vero lo tiene il server: qui si mostra soltanto, ripartendo ogni volta dal suo valore.
  useEffect(() => {
    setNow(seconds);
    if (!running) return;
    const origin = Date.now();
    const id = setInterval(() => setNow(seconds + Math.floor((Date.now() - origin) / 1000)), 500);
    return () => clearInterval(id);
  }, [seconds, running]);

  // Lo schermo resta acceso mentre il timer gira, se il dispositivo lo permette.
  useEffect(() => {
    if (!running || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    const request = () => {
      if (document.visibilityState === "visible") navigator.wakeLock.request("screen").then((l) => (lock = l), () => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [running]);

  const missing = Math.max(0, required - now);
  const run = (action: () => Promise<{ error?: string }>) => start(async () => setError((await action()).error ?? ""));

  return (
    <section>
      <p role="timer" aria-label={label} className={`text-[clamp(5.5rem,30vw,11rem)] leading-none font-black tracking-tight tabular-nums [font-stretch:62%] ${running ? "" : "text-soft"}`}>
        {clock(now)}
      </p>
      <p className="mt-2 mb-6 text-lg">
        {running
          ? status(missing ? (missing >= 60 ? `${Math.ceil(missing / 60)} min` : `${missing} secondi`) : null)
          : "Fermo. Il tempo non conta finché non riprendi."}
      </p>
      <div className="space-y-3">
        <Button disabled={missing > 0 || blocked || pending} onClick={() => run(onFinish)}>
          {finish}
        </Button>
        <Button kind="secondary" disabled={pending} onClick={() => run(onToggle)}>
          {running ? "Metti in pausa" : "Riprendi"}
        </Button>
        <Notice>{error}</Notice>
      </div>
    </section>
  );
}

export function Exam({ sessionId, questions }: { sessionId: string; questions: string[] }) {
  const router = useRouter();
  const [answers, setAnswers] = useState(questions.map(() => ""));
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const draft = `lockin:${sessionId}`;

  // Le risposte restano anche se l'app si chiude o l'AI non risponde.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draft) ?? "null");
      if (Array.isArray(saved) && saved.length === questions.length) setAnswers(saved.map(String));
    } catch {}
  }, [draft, questions.length]);

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  function write(i: number, value: string) {
    const next = answers.map((a, n) => (n === i ? value : a));
    setAnswers(next);
    try {
      localStorage.setItem(draft, JSON.stringify(next));
    } catch {}
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!photo) return setError("Manca la foto degli appunti.");
    setBusy(true);
    setError("");
    try {
      const r = await postJson("/api/ai/verifica", { sessionId, answers, photo: await shrinkPhoto(photo.file) });
      if (r.error) throw new Error(r.error);
      localStorage.removeItem(draft);
      router.refresh();
    } catch (e) {
      setError(`${(e as Error).message} Le risposte sono salvate.`);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <div>
        <h1 className="title mb-3">Dimostralo</h1>
        <p className="max-w-[46ch] text-soft">Rispondi senza guardare gli appunti. Con due risposte giuste su tre è chiusa, altrimenti si ripassa.</p>
      </div>
      {questions.map((q, i) => (
        <label key={`${i}-${q}`} className="block">
          <span className="heading mb-3 block">
            <MemoLine text={q} />
          </span>
          <textarea className="field" rows={4} required maxLength={3000} value={answers[i]} onChange={(e) => write(i, e.target.value)} />
        </label>
      ))}
      <div>
        <h2 className="heading mb-1">La foto degli appunti</h2>
        <p className="mb-3 text-soft">Quello che hai scritto oggi. La tua AI la guarda, noi non la teniamo.</p>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Foto degli appunti"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPhoto({ file, url: URL.createObjectURL(file) });
          }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.url} alt="La foto scelta" className="mb-3 max-h-64 w-auto" />}
        <Button kind="secondary" onClick={() => input.current?.click()}>
          {photo ? "Cambia foto" : "Scatta o scegli una foto"}
        </Button>
      </div>
      <Notice>{error}</Notice>
      <Button type="submit" busy={busy && "La tua AI sta correggendo"}>
        Consegna
      </Button>
    </form>
  );
}
