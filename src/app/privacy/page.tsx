import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/ui";
import { emailVia } from "@/lib/env";

export const metadata: Metadata = { title: "I tuoi dati" };

export default function Privacy() {
  return (
    <Page>
      <h1 className="title mb-8">I tuoi dati</h1>
      <div className="reading max-w-[64ch]">
        <h2>Cosa salviamo</h2>
        <ul>
          <li>Nome, email e orari di studio</li>
          <li>Esami, voti e CFU, testo estratto dai materiali, piano e materiale preparato dall&apos;AI</li>
          <li>Tempi delle sessioni, risposte alle verifiche, simulazioni (risposte e voti) e giorni saltati</li>
          <li>Se usi la palestra: giorni, orario, scheda, durata degli allenamenti e pesi che segni</li>
          <li>Se segui un hobby: traguardo, tappe e tempo dedicato</li>
          <li>La chiave della tua AI, cifrata</li>
          <li>L&apos;indirizzo del dispositivo per le notifiche, se le attivi</li>
        </ul>
        <h2>Cosa non salviamo</h2>
        <ul>
          <li>I file PDF: il testo viene letto nel tuo browser e il file resta da te</li>
          <li>Le foto: passano dalla tua AI e poi spariscono</li>
          <li>Le conversazioni con la spiegazione</li>
        </ul>
        <h2>Chi altro li vede</h2>
        <p>
          Materiali, risposte e foto vanno al servizio AI che colleghi tu, con le sue regole. Alcuni modelli gratuiti possono usare quello che ricevono per addestrarsi: non caricare dati riservati o di altre persone. Il sito e il database
          girano su Vercel e Neon, le email partono da {emailVia ?? "Gmail"}.
        </p>
        <p>Niente pubblicità, niente vendita di dati, niente statistiche di terzi. Per capire se il sito funziona guardiamo solo numeri complessivi, come quante persone hanno studiato oggi.</p>
        <h2>Come cancelli tutto</h2>
        <p>Da Impostazioni, Elimina il mio account. La cancellazione è immediata.</p>
        <h2>A chi scrivere</h2>
        <p>
          Lock In è un progetto personale e gratuito di Francesco Boscherini, che è il titolare dei dati. Per domande sui tuoi dati, o per averne una copia, correggerli o cancellarli, scrivi a{" "}
          <a href="mailto:support.lock.in.2027@gmail.com" className="font-semibold break-words underline underline-offset-4">
            support.lock.in.2027@gmail.com
          </a>
          .
        </p>
      </div>
      <p className="mt-10">
        <Link href="/" className="font-semibold underline underline-offset-4">
          Torna a Lock In
        </Link>
      </p>
    </Page>
  );
}
