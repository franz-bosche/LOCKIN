import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { AiConnect } from "@/components/ai-connect";
import { ButtonLink, Notice, Page } from "@/components/ui";
import { aiConnection, db } from "@/db";
import { PROVIDERS } from "@/lib/ai/providers";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Collega la tua AI" };

export default async function Connect({ searchParams }: PageProps<"/collega">) {
  const { user } = await requireMember();
  const { esito } = await searchParams;
  const [c] = await db.select().from(aiConnection).where(eq(aiConnection.userId, user.id));

  if (c)
    return (
      <Page>
        <h1 className="title mb-6">AI collegata</h1>
        <p className="mb-8 max-w-[46ch]">
          {PROVIDERS[c.provider].name} farà riassunti, domande e correzioni. Ora serve un esame.
        </p>
        <ButtonLink href="/esami/nuovo">Aggiungi il primo esame</ButtonLink>
        <ButtonLink href="/impostazioni" kind="plain" className="mt-4">
          Cambia AI
        </ButtonLink>
      </Page>
    );

  return (
    <Page>
      <h1 className="title mb-4">Collega la tua AI</h1>
      <p className="mb-6 max-w-[50ch] text-soft">
        È lei che fa il lavoro sporco. I materiali che carichi vanno al servizio che scegli; alcuni modelli gratuiti possono usarli per addestrarsi, quindi niente di riservato.
      </p>
      <div className="mb-6">
        <Notice>{esito === "errore" && "Il collegamento non è riuscito. Riprova."}</Notice>
      </div>
      <AiConnect />
    </Page>
  );
}
