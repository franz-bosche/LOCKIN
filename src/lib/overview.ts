import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { Provider } from "./ai/providers";

/** Spazio del piano gratuito di Neon. */
export const DB_LIMIT = 1024 ** 3;

const PERIODS = ["oggi", "settimana", "mese"] as const;
type Period = Record<(typeof PERIODS)[number], number>;

/** Solo conteggi: da qui non esce mai il nome, l'email o il materiale di qualcuno. */
export async function siteNumbers() {
  const start = (days: number) => sql`((date_trunc('day', now() at time zone 'Europe/Rome') - make_interval(days => ${days}::int)) at time zone 'Europe/Rome')`;
  const periods = (what: ReturnType<typeof sql>, column: ReturnType<typeof sql>) => sql`json_build_object(
    'oggi', ${what} filter (where ${column} >= ${start(0)}),
    'settimana', ${what} filter (where ${column} >= ${start(6)}),
    'mese', ${what} filter (where ${column} >= ${start(29)}))`;

  const { rows } = await db.execute(sql`select
    (select json_build_object(
      'iscritti', count(*),
      'profilo', count(*) filter (where exists (select 1 from profile p where p.user_id = u.id)),
      'ai', count(*) filter (where exists (select 1 from ai_connection a where a.user_id = u.id)),
      'esame', count(*) filter (where exists (select 1 from exam e where e.user_id = u.id)),
      'piano', count(*) filter (where exists (select 1 from task t where t.user_id = u.id)),
      'superata', count(*) filter (where exists (select 1 from study_session s where s.user_id = u.id and s.status = 'superata'))
    ) from "user" u) as steps,
    (select ${periods(sql`count(*)`, sql`created_at`)} from "user") as signups,
    (select ${periods(sql`count(distinct user_id)`, sql`started_at`)} from study_session) as active,
    (select ${periods(sql`count(*)`, sql`ended_at`)} from study_session where status = 'superata') as passed,
    (select ${periods(sql`count(*)`, sql`ended_at`)} from study_session where status = 'rifare') as failed,
    (select ${periods(sql`count(*)`, sql`sent_at`)} from notification) as reminders,
    (select ${periods(sql`sum(requests)`, sql`(day::timestamp at time zone 'Europe/Rome')`)} from ai_usage) as requests,
    (select coalesce(json_object_agg(provider, n), '{}') from (select provider, count(*)::int as n from ai_connection group by provider) c) as providers,
    (select count(*)::int from task where status = 'sospeso') as suspended,
    (select count(distinct user_id)::int from push_subscription) as push,
    (select count(*)::int from profile where open_from < (now() at time zone time_zone - interval '2 hours')::date) as behind,
    pg_database_size(current_database())::float8 as bytes`);
  return rows[0] as {
    steps: Record<"iscritti" | "profilo" | "ai" | "esame" | "piano" | "superata", number>;
    signups: Period;
    active: Period;
    passed: Period;
    failed: Period;
    reminders: Period;
    /** Senza richieste nel periodo il database risponde null. */
    requests: Record<keyof Period, number | null>;
    providers: Partial<Record<Provider, number>>;
    /** Verifiche ferme perché la AI non ha risposto. */
    suspended: number;
    push: number;
    /** Persone con giorni passati ancora aperti: se ce ne sono, il controllo periodico non sta girando. */
    behind: number;
    bytes: number;
  };
}

const REPO = "https://api.github.com/repos/franz-bosche/LOCKIN";
type Run = { name: string; head_sha: string; status: string; conclusion: string | null; html_url: string };
type Pull = { number: number; title: string; html_url: string; head: { sha: string } };
export type State = "ok" | "rotto" | "in corso" | "sconosciuto";

const stateOf = (run?: Run): State =>
  !run ? "sconosciuto" : run.status !== "completed" ? "in corso" : run.conclusion === "success" ? "ok" : run.conclusion === "cancelled" ? "sconosciuto" : "rotto";

/** Il repository è pubblico: niente chiavi. Se GitHub non risponde la pagina si apre lo stesso. */
export async function github(get: typeof fetch = fetch) {
  const read = async (path: string) => {
    const r = await get(`${REPO}${path}`, { headers: { accept: "application/vnd.github+json" }, next: { revalidate: 300 }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    return r.json();
  };
  try {
    const [pulls, main, tests] = (await Promise.all([
      read("/pulls?state=open&per_page=20"),
      read("/actions/runs?branch=main&per_page=20"),
      read("/actions/runs?event=pull_request&per_page=50"),
    ])) as [Pull[], { workflow_runs: Run[] }, { workflow_runs: Run[] }];
    // GitHub mette per primi i più recenti.
    const last = (name: string) => main.workflow_runs.find((r) => r.name === name);
    return {
      site: { state: stateOf(last("Sito vero")), url: last("Sito vero")?.html_url },
      tests: { state: stateOf(last("Test")), url: last("Test")?.html_url },
      pulls: pulls.map((p) => ({
        number: p.number,
        title: p.title,
        url: p.html_url,
        state: stateOf(tests.workflow_runs.find((r) => r.head_sha === p.head.sha && r.name === "Test")),
      })),
    };
  } catch (error) {
    console.error("GitHub non disponibile", error instanceof Error ? error.message : "errore");
    return null;
  }
}
