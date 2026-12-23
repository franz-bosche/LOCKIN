import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Page } from "@/components/ui";
import { db, exam, task } from "@/db";
import { daysBetween, formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Esami" };

export default async function Exams() {
  const { user, today } = await requireMember();
  const rows = await db
    .select({
      id: exam.id,
      name: exam.name,
      date: exam.date,
      total: sql<number>`count(*) filter (where ${task.id} is not null and ${task.status} != 'perso')::int`,
      done: sql<number>`count(*) filter (where ${task.status} = 'fatto')::int`,
    })
    .from(exam)
    .leftJoin(task, eq(task.examId, exam.id))
    .where(eq(exam.userId, user.id))
    .groupBy(exam.id)
    .orderBy(desc(exam.date));
  const ahead = rows.filter((r) => r.date >= today).reverse();
  const past = rows.filter((r) => r.date < today);

  const list = (items: typeof rows) => (
    <ul>
      {items.map((e) => (
        <li key={e.id} className="border-t-2 border-line">
          <Link href={`/esami/${e.id}`} className="grid grid-cols-[1fr_auto] items-end gap-4 py-5">
            <span>
              <span className="heading block">{e.name}</span>
              <span className="text-soft">
                {formatDay(e.date, { day: "numeric", month: "long", year: "numeric" })}. {e.total ? `${e.done} impegni chiusi su ${e.total}` : "Manca il piano"}
              </span>
            </span>
            {e.date >= today && (() => {
              const d = daysBetween(today, e.date);
              return (
                <span className="text-5xl leading-none font-extrabold tabular-nums [font-stretch:70%]" aria-label={`${d} ${d === 1 ? "giorno" : "giorni"}`}>
                  {d}
                </span>
              );
            })()}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <Page>
      <h1 className="title mb-8">Esami</h1>
      {ahead.length ? list(ahead) : <p className="mb-6 text-soft">Non hai esami in programma.</p>}
      <ButtonLink href="/esami/nuovo" className="mt-6">
        Aggiungi un esame
      </ButtonLink>
      {past.length > 0 && (
        <section className="mt-14 text-soft">
          <h2 className="heading mb-3">Già dati</h2>
          {list(past)}
        </section>
      )}
    </Page>
  );
}
