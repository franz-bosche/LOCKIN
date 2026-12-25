import type { Metadata } from "next";
import Link from "next/link";
import { PastExamForm, WhatIf } from "@/components/outcome-form";
import { Page } from "@/components/ui";
import { formatAverage, resultLabel, summarize } from "@/lib/libretto";
import { loadLibretto } from "@/lib/libretto-db";
import { formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Libretto" };

export default async function LibrettoPage() {
  const { user, today } = await requireMember();
  const exams = await loadLibretto(user.id);
  const s = summarize(exams);
  const figures = [
    { label: "Media ponderata", value: formatAverage(s.weighted) },
    { label: "Su 110", value: formatAverage(s.degree, 1) },
    { label: "CFU", value: String(s.cfu) },
    { label: "Media semplice", value: formatAverage(s.mean) },
  ];

  return (
    <Page>
      <Link href="/esami" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
        Torna agli esami
      </Link>
      <h1 className="title mt-2">Libretto</h1>

      {exams.length === 0 ? (
        <p className="mt-6 max-w-[46ch] text-soft">Ancora vuoto. Quando passi un esame segni voto e CFU nella sua pagina. Quelli dati prima di usare Lock In li aggiungi qui sotto.</p>
      ) : (
        <>
          <dl className="mt-8 grid grid-cols-2 gap-3">
            {figures.map((f) => (
              <div key={f.label} className="border-2 border-line bg-slab p-4">
                <dt className="text-base text-soft">{f.label}</dt>
                <dd className="mt-1 text-3xl font-extrabold tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-base text-soft">La lode vale 30 e le idoneità danno solo CFU. Il voto di partenza della laurea può cambiare: ogni ateneo ha le sue regole.</p>

          <section className="mt-12">
            <h2 className="heading mb-3">{s.count === 1 ? "Un esame superato" : `${s.count} esami superati`}</h2>
            <ul>
              {exams.map((e) => (
                <li key={e.id} className="border-t-2 border-line">
                  <Link href={`/esami/${e.id}`} className="flex min-h-11 items-baseline justify-between gap-4 py-3">
                    <span className="min-w-0">
                      <span className="block text-lg leading-snug font-semibold break-words">{e.name}</span>
                      <span className="text-base text-soft">
                        {formatDay(e.date, { day: "numeric", month: "long", year: "numeric" })}, {e.cfu} CFU
                      </span>
                    </span>
                    <span className="shrink-0 font-bold text-done">{resultLabel(e)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12" aria-labelledby="se-prendo">
            <h2 id="se-prendo" className="heading mb-3">
              E se al prossimo prendo…
            </h2>
            <WhatIf exams={exams} />
          </section>
        </>
      )}

      <section className="mt-12" aria-labelledby="gia-dato">
        <h2 id="gia-dato" className="heading mb-3">
          Aggiungi un esame già dato
        </h2>
        <PastExamForm today={today} />
      </section>
    </Page>
  );
}
