"use client";
import { useEffect, useState } from "react";
import { savePush, testPush } from "@/app/actions";
import { Button, Notice } from "./ui";

type State = "loading" | "off" | "on" | "denied" | "install" | "unsupported";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

function decode(key: string) {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function Notifications({ publicKey }: { publicKey?: string }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (isApple() && !isInstalled()) return setState("install");
      if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const registration = await navigator.serviceWorker.getRegistration();
      setState((await registration?.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, [publicKey]);

  async function enable() {
    setBusy(true);
    setMessage({});
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "denied" : "off");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(publicKey!) });
      const { endpoint, keys } = subscription.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const r = await savePush({ endpoint, keys });
      if (r.error) {
        await subscription.unsubscribe();
        return setMessage({ error: r.error });
      }
      setState("on");
    } catch {
      setMessage({ error: "Il browser non ha attivato le notifiche. Riprova." });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    const r = await testPush();
    setMessage(r.error ? { error: r.error } : { ok: "Inviata. Se non la vedi, controlla la modalità silenziosa." });
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      {state === "install" && (
        <div>
          <p className="mb-3">Su iPhone e iPad le notifiche arrivano solo se installi l&apos;app:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Apri questa pagina in Safari</li>
            <li>Tocca il tasto Condividi</li>
            <li>Scegli Aggiungi alla schermata Home</li>
            <li>Apri Lock In dalla nuova icona e torna qui</li>
          </ol>
        </div>
      )}
      {state === "unsupported" && <p>Questo browser non riceve notifiche. Usa Chrome, Edge o Safari aggiornati.</p>}
      {state === "denied" && <p>Hai bloccato le notifiche. Riattivale dalle impostazioni del browser per questo sito, poi ricarica la pagina.</p>}
      {state === "off" && (
        <Button onClick={enable} busy={busy && "Attivo"}>
          Attiva le notifiche
        </Button>
      )}
      {state === "on" && (
        <>
          <p>Attive su questo dispositivo.</p>
          <Button kind="secondary" onClick={test} busy={busy && "Invio"}>
            Mandami una prova
          </Button>
        </>
      )}
      <Notice>{message.error}</Notice>
      {message.ok && <Notice tone="done">{message.ok}</Notice>}
    </div>
  );
}

type InstallEvent = Event & { prompt: () => Promise<unknown> };

/** Su Chrome ed Edge, quindi anche su Windows, offre l'installazione con un clic. */
export function Install() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setInstalled(isInstalled());
    const keep = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
    };
    const done = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  if (installed) return <p>Lock In è installata su questo dispositivo.</p>;
  if (event)
    return (
      <Button kind="secondary" onClick={() => event.prompt().then(() => setEvent(null))}>
        Installa Lock In
      </Button>
    );
  return <p>Su Windows aprila in Chrome o Edge e scegli Installa dalla barra degli indirizzi. Su iPhone usa Condividi in Safari, poi Aggiungi alla schermata Home.</p>;
}
