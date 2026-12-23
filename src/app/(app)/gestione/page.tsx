import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Page } from "@/components/ui";
import { PROVIDERS, type Provider } from "@/lib/ai/providers";
import { emailEnabled, emailVia } from "@/lib/env";
import { pushEnabled } from "@/lib/notify/push";
import { DB_LIMIT, github, siteNumbers, type State } from "@/lib/overview";
import { requireOwner } from "@/lib/owner";

export const metadata: Metadata = { title: "Gestione", robots: { index: false } };

const LABEL: Record<State, string> = { ok: "A posto", rotto: "Da guardare", "in corso": "In corso", sconosciuto: "Non si sa" };
const TONE: Record<State, string> = { ok: "text-done", rotto: "text-alarm", "in corso": "text-soft", sconosciuto: "text-soft" };

const LINKS = [
  ["Vercel: sito, errori e database", "https://vercel.com/dashboard"],
  ["GitHub: codice e modifiche", "https://github.com/franz-bosche/LOCKIN"],
  ["Google: accesso", "https://console.cloud.google.com/auth/audience"],
  ["Posta di assistenza", "https://mail.google.com/"],
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t-2 border-line py-8">
      <h2 className="heading mb-4">{title}</h2>
      {children}
    </section>
  );
}

function Row({ name, state, note, url }: { name: string; state: State; note?: string; url?: string }) {
  return (
    <li className="flex items-baseline justify-between gap-4 py-2.5">
      <span className="min-w-0">
        {url ? (
          <a href={url} className="font-semibold break-words underline underline-offset-4">
            {name}
          </a>
        ) : (
          <span className="font-semibold">{name}</span>
        )}
        {note && <span className="block text-base text-soft">{note}</span>}
      </span>
      <span className={`shrink-0 font-semibold ${TONE[state]}`}>{LABEL[state]}</span>
    </li>
  );
}

export default async function Overview() {
  await requireOwner();
  const [n, git] = await Promise.all([siteNumbers(), github()]);

  const full = n.bytes / DB_LIMIT;
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);
  const steps = [
    ["Si sono iscritti", n.steps.iscritti],
    ["Hanno messo gli orari", n.steps.profilo],
    ["Hanno collegato una AI", n.steps.ai],
    ["Hanno aggiunto un esame", n.steps.esame],
    ["Hanno un piano", n.steps.piano],
    ["Hanno superato una verifica", n.steps.superata],
  ] as const;
  const activity = [
    ["Nuovi iscritti", n.signups],
    ["Persone che hanno studiato", n.active],
    ["Verifiche superate", n.passed],
    ["Verifiche da rifare", n.failed],
    ["Promemoria partiti", n.reminders],
    ["Richieste alle AI", n.requests],
  ] as const;

  return (
    <Page>
      <h1 className="title">Gestione</h1>
      <p className="mt-3 mb-8 text-soft">
        Aggiornato alle {new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(new Date())}. Ricarica per rileggere.
      </p>

      <Section title="Stato del sito">
        <ul>
          <Row name="Sito online" state={git?.site.state ?? "sconosciuto"} url={git?.site.url} note={version && `Versione ${version}`} />
          <Row name="Test del codice" state={git?.tests.state ?? "sconosciuto"} url={git?.tests.url} />
          <Row
            name="Database"
            state={full < 0.7 ? "ok" : "rotto"}
            note={`${Math.round(n.bytes / 1024 ** 2)} MB su ${DB_LIMIT / 1024 ** 2} (${Math.round(full * 100)}%)`}
          />
          <Row name="Controllo periodico" state={n.behind ? "rotto" : "ok"} note={n.behind ? `Giornate non chiuse per ${n.behind} ${n.behind === 1 ? "persona" : "persone"}` : undefined} />
          <Row name="Notifiche" state={pushEnabled ? "ok" : "rotto"} note={`Attive per ${n.push} ${n.push === 1 ? "persona" : "persone"}`} />
          <Row name="Verifiche ferme per la AI" state={n.suspended ? "rotto" : "ok"} note={`${n.suspended} in sospeso`} />
          {emailVia && <Row name="Email" state="ok" note={`Accese, partono da ${emailVia}`} />}
        </ul>
        {!emailEnabled && <p className="mt-3 text-soft">Le email sono spente: mancano GMAIL_USER e GMAIL_APP_PASSWORD tra le variabili di Vercel.</p>}
        {!git && <p className="mt-3 text-soft">GitHub non risponde. Riprova tra qualche minuto.</p>}
      </Section>

      <Section title="Dove si fermano le persone">
        <ol>
          {steps.map(([name, value], i) => (
            <li key={name} className="flex items-baseline justify-between gap-4 py-2">
              <span>
                {name}
                {i > 0 && steps[i - 1]![1] > value && <span className="block text-base text-soft">{steps[i - 1]![1] - value} in meno del passo prima</span>}
              </span>
              <span className="text-xl font-bold tabular-nums">{value}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="AI collegate">
        <ul>
          {(Object.keys(PROVIDERS) as Provider[]).map((id) => (
            <li key={id} className="flex items-baseline justify-between gap-4 py-2">
              <span>{PROVIDERS[id].name}</span>
              <span className="text-xl font-bold tabular-nums">{n.providers[id] ?? 0}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-soft">Solo numeri: le chiavi sono cifrate e non compaiono da nessuna parte.</p>
      </Section>

      <Section title="Attività">
        <table className="w-full">
          <thead>
            <tr className="text-right text-base text-soft">
              <td />
              <th scope="col" className="pl-3 font-semibold whitespace-nowrap">
                Oggi
              </th>
              <th scope="col" className="pl-3 font-semibold whitespace-nowrap">
                7 gg
              </th>
              <th scope="col" className="pl-3 font-semibold whitespace-nowrap">
                30 gg
              </th>
            </tr>
          </thead>
          <tbody>
            {activity.map(([name, p]) => (
              <tr key={name} className="text-right tabular-nums">
                <th scope="row" className="py-2 text-left leading-snug font-normal">
                  {name}
                </th>
                <td className="pl-3 font-bold">{p.oggi ?? 0}</td>
                <td className="pl-3 font-bold">{p.settimana ?? 0}</td>
                <td className="pl-3 font-bold">{p.mese ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Modifiche in attesa">
        {!git ? (
          <p className="text-soft">GitHub non risponde.</p>
        ) : git.pulls.length ? (
          <ul>
            {git.pulls.map((p) => (
              <Row key={p.number} name={`PR ${p.number}: ${p.title}`} state={p.state} url={p.url} />
            ))}
          </ul>
        ) : (
          <p className="text-soft">Nessuna.</p>
        )}
      </Section>

      <Section title="Vai a">
        <ul>
          {LINKS.map(([name, url]) => (
            <li key={url}>
              <a href={url} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
                {name}
              </a>
            </li>
          ))}
        </ul>
      </Section>
    </Page>
  );
}
