import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { GymCard } from "@/components/gym-card";
import { WeekNote } from "@/components/week-note";
import { HobbyCards } from "@/components/hobby-cards";
import { OutcomeNote } from "@/components/outcome-note";
import { Overview } from "@/components/overview";
import { Preparer } from "@/components/preparer";
import { SkipAnswer } from "@/components/skip-answer";
import { StartButton } from "@/components/start-button";
import { ButtonLink, DaysLeft, Page } from "@/components/ui";
import { endPause, startAhead } from "@/app/actions";
import { aiConnection, db, dayLog, pause } from "@/db";
import { loadArea } from "@/lib/areas-db";
import { loadHobbies } from "@/lib/hobby-db";
import { isEarly } from "@/lib/streak";
import { dueCardCount, nextTask, startedToday, studyOverview, tasksForToday, upcomingExams, type TodayTask } from "@/lib/study";
import { addDays, daysBetween, formatDay, formatMinutes, parseTime } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Oggi" };

const label = (t: Pick<TodayTask, "kind" | "title" | "part" | "parts">) =>
  `${t.kind === "ripasso" ? "Ripassa: " : ""}${t.title}${t.parts > 1 ? ` (parte ${t.part} di ${t.parts})` : ""}`;

function detail(t: TodayTask) {
  const base = `${t.examName}, ${formatMinutes(t.minutes)}`;
  if (t.status === "fatto") return "Verificato";
  if (t.status === "sospeso") return `${t.examName}. Verifica in sospeso: la tua AI non ha risposto`;
  if (isEarly(t)) return `${base}. Portato avanti per oggi`;
  return t.carried > 0 ? `${base}. Recupero, rimandato ${t.carried === 1 ? "una volta" : `${t.carried} volte`}` : base;
}

function Paused({ to }: { to: string }) {
  return (
    <section className="mt-8 border-l-4 border-done pl-4">
      <h2 className="heading">In pausa fino a {formatDay(to)}</h2>
      <p className="my-3 text-soft">Gli impegni si spostano da soli e la serie resta dov&apos;è.</p>
      <ActionButton action={endPause} kind="secondary">
        Riprendi oggi
      </ActionButton>
    </section>
  );
}

export default async function Today() {
  const { user, profile, today, minutes } = await requireMember();
  const [exams, tasks, cards, [connection], [skip], [paused], started, gym, allHobbies] = await Promise.all([
    upcomingExams(user.id, today),
    tasksForToday(user.id, today),
    dueCardCount(user.id),
    db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id)),
    db
      .select()
      .from(dayLog)
      .where(and(eq(dayLog.userId, user.id), eq(dayLog.outcome, "saltato"), isNull(dayLog.reason)))
      .orderBy(asc(dayLog.day))
      .limit(1),
    db.select().from(pause).where(and(eq(pause.userId, user.id), lte(pause.from, today), gte(pause.to, today))),
    startedToday(user.id, today, profile.timeZone),
    loadArea(user.id, "palestra", today),
    loadHobbies(user.id, today),
  ]);
  const hobbies = allHobbies.filter((h) => !h.finishedOn);

  if (skip && !paused) {
    const yesterday = skip.day === addDays(today, -1);
    return (
      <Page field="debito" className="flex min-h-full flex-col justify-end">
        <SkipAnswer day={skip.day} title={yesterday ? "Ieri hai saltato" : `Hai mollato ${formatDay(skip.day, { weekday: "long", day: "numeric", month: "long" })}`} />
      </Page>
    );
  }

  const exam = exams[0];
  if (!exam && (gym || hobbies.length || !profile.study))
    return (
      <Page>
        <h1 className="title">Oggi</h1>
        <p className="mt-1 text-soft first-letter:uppercase">{formatDay(today)}</p>
        {(gym || hobbies.length > 0) && (
          <Link href="/settimana" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            La tua settimana
          </Link>
        )}
        {paused && <Paused to={paused.to} />}
        <OutcomeNote userId={user.id} today={today} />
        {gym ? (
          <GymCard gym={gym} today={today} paused={Boolean(paused)} main />
        ) : hobbies.length ? null : (
          <section className="mt-10">
            <p className="mb-5">Non stai tenendo sotto controllo niente. Da dove riparti?</p>
            <ButtonLink href="/palestra">Aggiungi la palestra</ButtonLink>
            <div className="mt-4 flex flex-wrap gap-x-6">
              <ButtonLink href="/hobby/nuovo" kind="plain">
                Aggiungi un hobby
              </ButtonLink>
              <ButtonLink href="/impostazioni" kind="plain">
                Aggiungi lo studio
              </ButtonLink>
            </div>
          </section>
        )}
        <HobbyCards hobbies={hobbies} paused={Boolean(paused)} main={!gym} />
        <WeekNote userId={user.id} today={today} timeZone={profile.timeZone} />
        {profile.study && (
          <section className="mt-12 border-t-2 border-line pt-8">
            <h2 className="heading">Nessun esame in programma</h2>
            <p className="mt-2 mb-5 text-soft">Dimmi cosa devi dare e quando.</p>
            <ButtonLink href="/esami/nuovo" kind="secondary">
              Aggiungi un esame
            </ButtonLink>
          </section>
        )}
      </Page>
    );
  if (!exam)
    return (
      <Page>
        <h1 className="title mb-4">Nessun esame, nessun piano</h1>
        <p className="mb-8 max-w-[42ch] text-soft">Dimmi cosa devi dare e quando. Al resto penso io, tranne che a studiare.</p>
        <ButtonLink href="/esami/nuovo">Aggiungi un esame</ButtonLink>
        <Link href="/progressi" className="mt-4 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
          Progressi
        </Link>
        <OutcomeNote userId={user.id} today={today} />
      </Page>
    );

  const scheduled = tasks.filter((t) => !isEarly(t));
  const early = tasks.filter(isEarly);
  const [main, ...rest] = scheduled;
  const openDue = scheduled.filter((t) => t.status !== "fatto");
  const open = tasks.filter((t) => t.status !== "fatto");
  const late = !paused && !started && openDue.length > 0 && minutes > parseTime(profile.mainTime);
  const days = daysBetween(today, exam.date);
  const canAdvance = open.length === 0 && !paused;
  const [next, overview] = await Promise.all([
    !tasks.length || canAdvance ? nextTask(user.id, today) : Promise.resolve(null),
    !paused && exams.length >= 2 ? studyOverview({ userId: user.id, today, weekly: profile.weekly }) : Promise.resolve(null),
  ]);

  return (
    <Page field={late ? "debito" : undefined}>
      <h1>
        <span className="sr-only">{days} </span>
        {days > 0 ? <DaysLeft days={days} /> : <span className="title block">Oggi</span>}
        <span className="heading mt-4 block">
          {days > 1 ? "giorni a" : days === 1 ? "giorno a" : "c'è"} {exam.name}
        </span>
      </h1>
      <p className="mt-1 text-soft">
        {profile.streak ? `Serie di ${profile.streak} ${profile.streak === 1 ? "giorno" : "giorni"}.` : "Serie a zero."}
        {profile.best > 0 && ` Record ${profile.best}.`}{" "}
        <Link href="/progressi" className="font-semibold text-fg underline underline-offset-4">
          Progressi
        </Link>
        <Link href="/settimana" className="ml-4 font-semibold text-fg underline underline-offset-4">
          Settimana
        </Link>
      </p>

      {paused && <Paused to={paused.to} />}

      <OutcomeNote userId={user.id} today={today} />

      {!connection && (
        <section className="mt-8 border-l-4 border-alarm pl-4">
          <p className="mb-3 font-semibold">Senza una AI collegata non posso preparare né correggere niente.</p>
          <ButtonLink href="/collega" kind="secondary">
            Collega la tua AI
          </ButtonLink>
        </section>
      )}

      {main ? (
        <section className="mt-10">
          <p className="font-semibold">
            {main.status === "fatto" ? "La principale è chiusa" : late ? `Dovevi iniziare alle ${profile.mainTime}` : `Sessione principale, alle ${profile.mainTime}`}
          </p>
          <h2 className={`title mt-2 ${main.status === "fatto" ? "text-done" : ""}`}>{label(main)}</h2>
          <p className="mt-3 mb-5 text-soft">{detail(main)}</p>
          {main.status !== "fatto" && <StartButton taskId={main.id} label={main.status === "sospeso" ? "Riprova la verifica" : "Inizia"} />}
          <Link href={`/argomento/${main.topicId}`} className="mt-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            Apri il materiale
          </Link>
        </section>
      ) : tasks.length === 0 && !(canAdvance && next) ? (
        <section className="mt-10">
          <h2 className="heading">Oggi niente in programma</h2>
          <p className="mt-2 text-soft">
            {next ? `Si riprende ${formatDay(next.day)} con ${next.title}.` : "Il piano è vuoto. Carica i materiali dell'esame."}
          </p>
          {!next && (
            <ButtonLink href={`/esami/${exam.id}`} className="mt-5">
              Vai a {exam.name}
            </ButtonLink>
          )}
        </section>
      ) : null}

      {!paused && overview && overview.exams.length >= 2 && <Overview overview={overview} today={today} />}

      {rest.length > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-2">Da chiudere entro stasera</h2>
          <ul>
            {rest.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 border-t-2 border-line py-4">
                <Link href={`/argomento/${t.topicId}`} className="min-w-0">
                  <span className={`block text-lg leading-snug font-semibold ${t.status === "fatto" ? "text-done" : ""}`}>{label(t)}</span>
                  <span className="text-base text-soft">{detail(t)}</span>
                </Link>
                {t.status !== "fatto" && <StartButton taskId={t.id} kind="secondary" label={t.status === "sospeso" ? "Riprova" : "Inizia"} describe={t.title} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {gym && <GymCard gym={gym} today={today} paused={Boolean(paused)} />}

      <HobbyCards hobbies={hobbies} paused={Boolean(paused)} />

      {early.length > 0 && (
        <section className="mt-12">
          <h2 className="heading mb-2">Portato avanti</h2>
          <ul>
            {early.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 border-t-2 border-line py-4">
                <Link href={`/argomento/${t.topicId}`} className="min-w-0">
                  <span className={`block text-lg leading-snug font-semibold ${t.status === "fatto" ? "text-done" : ""}`}>{label(t)}</span>
                  <span className="text-base text-soft">{detail(t)}</span>
                </Link>
                {t.status !== "fatto" && (
                  <StartButton taskId={t.id} label={t.status === "sospeso" ? "Riprova" : "Riprendi"} describe={t.title} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canAdvance && next && (
        <section className={tasks.length === 0 ? "mt-10" : "mt-12 border-t-2 border-line pt-8"}>
          <h2 className="heading">{tasks.length === 0 ? "Oggi sei libero. Vuoi portarti avanti?" : "Hai finito. Vuoi portarti avanti?"}</h2>
          <p className="mt-2 text-lg font-semibold">{label(next)}</p>
          <p className="mt-1 mb-5 text-soft">
            {next.examName}, {formatMinutes(next.minutes)} · {formatDay(next.day)}
          </p>
          <ActionButton action={startAhead}>Porta avanti e inizia</ActionButton>
        </section>
      )}

      <WeekNote userId={user.id} today={today} timeZone={profile.timeZone} />

      {cards > 0 && (
        <section className="mt-10">
          <ButtonLink href="/ripasso" kind="secondary" className="w-full">
            {cards === 1 ? "Una carta da ripassare" : `${cards} carte da ripassare`}
          </ButtonLink>
        </section>
      )}

      {connection && (
        <div className="mt-8">
          <Preparer topics={[...new Map(open.filter((t) => !t.prepared).map((t) => [t.topicId, { id: t.topicId, title: t.title }])).values()].slice(0, 3)} />
        </div>
      )}
    </Page>
  );
}
