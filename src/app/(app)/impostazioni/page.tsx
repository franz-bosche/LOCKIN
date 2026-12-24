import { and, eq, gte, lte } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { disconnectAi, endPause, signOut } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Install, Notifications } from "@/components/notifications";
import { ScheduleForm } from "@/components/schedule-form";
import { DeleteAccount, EmailToggle, ModelForm, PauseForm } from "@/components/settings";
import { ButtonLink, Page } from "@/components/ui";
import { aiConnection, aiUsage, area, db, pause } from "@/db";
import { PROVIDERS } from "@/lib/ai/providers";
import { emailEnabled } from "@/lib/env";
import { isOwner } from "@/lib/owner";
import { formatDay, localNow } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Impostazioni" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t-2 border-line py-8">
      <h2 className="heading mb-4">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export default async function Settings() {
  const { user, profile, today } = await requireMember();
  const [[ai], [usage], [paused], [gym]] = await Promise.all([
    db.select().from(aiConnection).where(eq(aiConnection.userId, user.id)),
    db.select().from(aiUsage).where(and(eq(aiUsage.userId, user.id), eq(aiUsage.day, localNow(new Date(), "UTC").day))),
    db.select().from(pause).where(and(eq(pause.userId, user.id), lte(pause.from, today), gte(pause.to, today))),
    db.select().from(area).where(and(eq(area.userId, user.id), eq(area.kind, "palestra"))),
  ]);

  return (
    <Page>
      <h1 className="title mb-8">Impostazioni</h1>
      <Section title="Notifiche">
        <Notifications publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY} />
        {emailEnabled && <EmailToggle on={profile.emailReminders} />}
      </Section>
      <Section title="La tua AI">
        {ai ? (
          <>
            <p>
              {PROVIDERS[ai.provider].name}, chiave che finisce per {ai.keyHint}. {usage?.requests ?? 0} richieste oggi.
            </p>
            <ModelForm model={ai.model} vision={ai.vision} />
            <ActionButton kind="plain" action={disconnectAi} confirm="Tocca ancora per scollegarla">
              Scollega questa AI
            </ActionButton>
          </>
        ) : (
          <ButtonLink href="/collega">Collega la tua AI</ButtonLink>
        )}
      </Section>
      <Section title="Palestra">
        {gym ? (
          <>
            <p>
              {gym.days.length === 1 ? "Un allenamento" : `${gym.days.length} allenamenti`} a settimana, alle {gym.time}.
            </p>
            <ButtonLink href="/palestra" kind="secondary">
              Cambia giorni e orario
            </ButtonLink>
          </>
        ) : (
          <>
            <p className="max-w-[50ch]">Giorni fissi e una serie tutta sua, separata dallo studio.</p>
            <ButtonLink href="/palestra" kind="secondary">
              Aggiungi la palestra
            </ButtonLink>
          </>
        )}
      </Section>
      <Section title="Hobby">
        <p className="max-w-[50ch]">Ore fisse a settimana, o un traguardo diviso in tappe.</p>
        <ButtonLink href="/hobby" kind="secondary">
          Vai agli hobby
        </ButtonLink>
      </Section>
      <Section title={profile.study ? "Orari di studio" : "Aggiungi lo studio"}>
        <ScheduleForm mode="modifica" initial={{ mainTime: profile.mainTime, weekly: profile.study ? profile.weekly : [120, 120, 120, 120, 120, 180, 0] }} />
      </Section>
      <Section title="Pausa">
        {paused ? (
          <>
            <p>Sei in pausa fino a {formatDay(paused.to)}.</p>
            <ActionButton kind="secondary" action={endPause}>
              Riprendi oggi
            </ActionButton>
          </>
        ) : (
          <>
            <p className="max-w-[50ch]">Per malattia o emergenze vere. Gli impegni si spostano e la serie resta. La data dell&apos;esame no.</p>
            <PauseForm />
          </>
        )}
      </Section>
      <Section title="Installa l'app">
        <Install />
      </Section>
      <Section title="Account">
        <p>{user.email}</p>
        {isOwner(user) && (
          <ButtonLink href="/gestione" kind="secondary">
            Gestione del sito
          </ButtonLink>
        )}
        <ActionButton kind="secondary" action={signOut}>
          Esci
        </ActionButton>
        <p>
          <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Come trattiamo i tuoi dati
          </Link>
        </p>
        <DeleteAccount />
      </Section>
    </Page>
  );
}
