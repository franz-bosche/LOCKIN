import Link from "next/link";
import { redirect } from "next/navigation";
import { Login } from "@/components/login";
import { DaysLeft, Notice, Page } from "@/components/ui";
import { emailEnabled, googleEnabled } from "@/lib/env";
import { getUser } from "@/lib/user";

export default async function Home({ searchParams }: PageProps<"/">) {
  if (await getUser()) redirect("/oggi");
  const { errore } = await searchParams;
  return (
    <Page className="flex min-h-dvh flex-col justify-between gap-12 md:max-w-5xl md:flex-row md:items-end md:gap-16">
      <div className="md:flex-1">
        <p className="heading mb-8">Lock In</p>
        <DaysLeft days={12} />
        <h1 className="heading mt-5 max-w-[22ch]">giorni all&apos;esame. Oggi cosa hai fatto?</h1>
        <p className="mt-4 max-w-[46ch] text-soft">
          Carica le dispense. Lock In fa il piano, i riassunti e le domande con la tua AI. Tu studi, lui controlla. Se salti, lo ritrovi domani.
        </p>
      </div>
      <div className="md:w-96">
        <div className="mb-6">
          <Notice>{errore === "link" ? "Il link è scaduto o già usato. Chiedine un altro." : errore ? "Accesso non riuscito. Riprova." : null}</Notice>
        </div>
        <Login google={googleEnabled} email={emailEnabled} />
        <p className="mt-8 text-base text-soft">
          Gratis, per maggiorenni.{" "}
          <Link href="/privacy" className="underline underline-offset-4">
            Come trattiamo i tuoi dati
          </Link>
        </p>
      </div>
    </Page>
  );
}
