import type { LoggedExercise, Workout } from "@/lib/gym";
import type { Stage } from "@/lib/hobby";
import type { Outcome } from "@/lib/libretto";
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  bigint,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const day = (name: string) => date(name, { mode: "string" });
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

// --- Accesso (nomi richiesti da Better Auth) ---

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: at("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: at("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: userId(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: userId(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// --- Lock In ---

export const profile = pgTable("profile", {
  userId: userId().primaryKey(),
  adultAt: at("adult_at").notNull().defaultNow(),
  timeZone: text("time_zone").notNull().default("Europe/Rome"),
  /** Ora della sessione principale, "HH:MM". */
  mainTime: text("main_time").notNull(),
  /** Minuti disponibili, da lunedì a domenica. */
  weekly: jsonb("weekly").$type<number[]>().notNull(),
  streak: integer("streak").notNull().default(0),
  best: integer("best").notNull().default(0),
  /** Primo giorno non ancora chiuso. */
  openFrom: day("open_from").notNull(),
  /** Falso per chi usa Lock In solo per altro: niente esami, niente ore di studio. */
  study: boolean("study").notNull().default(true),
  emailReminders: boolean("email_reminders").notNull().default(true),
  createdAt: createdAt(),
});

export const pause = pgTable(
  "pause",
  { id: id(), userId: userId(), from: day("from_day").notNull(), to: day("to_day").notNull(), createdAt: createdAt() },
  (t) => [index("pause_user_idx").on(t.userId)],
);

export const aiConnection = pgTable("ai_connection", {
  userId: userId().primaryKey(),
  provider: text("provider").$type<"openrouter" | "openai" | "anthropic" | "google">().notNull(),
  sealedKey: text("sealed_key").notNull(),
  keyHint: text("key_hint").notNull(),
  model: text("model").notNull(),
  vision: boolean("vision").notNull().default(true),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const aiUsage = pgTable(
  "ai_usage",
  { userId: userId(), day: day("day").notNull(), requests: integer("requests").notNull().default(0) },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

export const exam = pgTable(
  "exam",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    date: day("date").notNull(),
    missingMinutes: integer("missing_minutes").notNull().default(0),
    /** Vuoto finché non è superato: bocciati, ritirati e voti rifiutati spostano la data all'appello dopo. */
    outcome: text("outcome").$type<Outcome>(),
    /** In trentesimi. Vuoto per le idoneità. */
    grade: integer("grade"),
    laude: boolean("laude").notNull().default(false),
    cfu: integer("cfu"),
    createdAt: createdAt(),
  },
  (t) => [index("exam_user_idx").on(t.userId, t.date)],
);

export const material = pgTable(
  "material",
  {
    id: id(),
    userId: userId(),
    examId: text("exam_id").notNull().references(() => exam.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").$type<"pdf" | "foto" | "testo">().notNull(),
    pages: jsonb("pages").$type<string[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("material_exam_idx").on(t.examId)],
);

export type Source = { materialId: string; from: number; to: number };
export type Question = { question: string; answer: string };

export const topic = pgTable(
  "topic",
  {
    id: id(),
    userId: userId(),
    examId: text("exam_id").notNull().references(() => exam.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    minutes: integer("minutes").notNull(),
    source: jsonb("source").$type<Source>().notNull(),
    summary: text("summary"),
    outline: text("outline"),
    questions: jsonb("questions").$type<Question[]>(),
    /** Evita di pagare due volte la stessa preparazione se partono due richieste insieme. */
    preparingAt: at("preparing_at"),
    /** L'utente dichiara di sapere già l'argomento: esce dallo studio, resta nei ripassi. */
    known: boolean("known").notNull().default(false),
  },
  (t) => [index("topic_exam_idx").on(t.examId, t.position)],
);

export const flashcard = pgTable(
  "flashcard",
  {
    id: id(),
    userId: userId(),
    topicId: text("topic_id").notNull().references(() => topic.id, { onDelete: "cascade" }),
    front: text("front").notNull(),
    back: text("back").notNull(),
    state: jsonb("state").notNull(),
    due: at("due").notNull(),
  },
  (t) => [index("flashcard_due_idx").on(t.userId, t.due), index("flashcard_topic_idx").on(t.topicId)],
);

export const task = pgTable(
  "task",
  {
    id: id(),
    userId: userId(),
    examId: text("exam_id").notNull().references(() => exam.id, { onDelete: "cascade" }),
    topicId: text("topic_id").notNull().references(() => topic.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"studio" | "ripasso">().notNull(),
    day: day("day").notNull(),
    minutes: integer("minutes").notNull(),
    part: integer("part").notNull().default(1),
    parts: integer("parts").notNull().default(1),
    /** Quota dell'argomento coperta da questo blocco, 0-1. Serve a ricalcolare il piano senza rifare il già fatto. */
    share: real("share").notNull().default(0),
    sort: integer("sort").notNull(),
    status: text("status").$type<"da_fare" | "sospeso" | "fatto" | "perso">().notNull().default("da_fare"),
    suspendedOn: day("suspended_on"),
    carried: integer("carried").notNull().default(0),
    doneAt: at("done_at"),
  },
  (t) => [index("task_user_day_idx").on(t.userId, t.day), index("task_exam_idx").on(t.examId)],
);

export type Check = Question & { given: string; ok: boolean; note: string };

export const studySession = pgTable(
  "study_session",
  {
    id: id(),
    userId: userId(),
    taskId: text("task_id").notNull().references(() => task.id, { onDelete: "cascade" }),
    status: text("status").$type<"attiva" | "domande" | "superata" | "rifare" | "annullata">().notNull().default("attiva"),
    retry: boolean("retry").notNull().default(false),
    startedAt: at("started_at").notNull().defaultNow(),
    /** Il timer vive qui, non nel browser: secondi già contati più l'istante di ripartenza. */
    seconds: integer("seconds").notNull().default(0),
    runningSince: at("running_since"),
    questions: jsonb("questions").$type<Question[]>(),
    checks: jsonb("checks").$type<Check[]>(),
    photoNote: text("photo_note"),
    endedAt: at("ended_at"),
  },
  (t) => [index("study_session_task_idx").on(t.taskId), index("study_session_user_idx").on(t.userId, t.startedAt)],
);

export const dayLog = pgTable(
  "day_log",
  {
    userId: userId(),
    day: day("day").notNull(),
    outcome: text("outcome").$type<"tenuto" | "saltato" | "pausa" | "vuoto">().notNull(),
    streakBefore: integer("streak_before").notNull(),
    open: integer("open").notNull(),
    reason: text("reason").$type<"voglia" | "tempo" | "difficile" | "male">(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** Gli ambiti oltre allo studio, ognuno con i suoi giorni fissi e la sua serie. */
export type AreaKind = "palestra";

export const area = pgTable(
  "area",
  {
    userId: userId(),
    kind: text("kind").$type<AreaKind>().notNull(),
    /** Giorni fissi, 0 = lunedì. */
    days: jsonb("days").$type<number[]>().notNull(),
    time: text("time").notNull(),
    minutes: integer("minutes").notNull(),
    streak: integer("streak").notNull().default(0),
    best: integer("best").notNull().default(0),
    openFrom: day("open_from").notNull(),
    recoverOn: day("recover_on"),
    /** La scheda di palestra: gli allenamenti nell'ordine in cui si alternano. */
    sheet: jsonb("sheet").$type<Workout[]>(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

export const activity = pgTable(
  "activity",
  {
    id: id(),
    userId: userId(),
    kind: text("kind").$type<AreaKind>().notNull(),
    day: day("day").notNull(),
    minutes: integer("minutes").notNull(),
    status: text("status").$type<"attiva" | "fatto" | "saltato">().notNull().default("attiva"),
    workout: text("workout"),
    log: jsonb("log").$type<LoggedExercise[]>(),
    startedAt: at("started_at").notNull().defaultNow(),
    seconds: integer("seconds").notNull().default(0),
    runningSince: at("running_since"),
    endedAt: at("ended_at"),
  },
  (t) => [uniqueIndex("activity_once_idx").on(t.userId, t.kind, t.day)],
);

/** Un hobby ha dei minuti da fare ogni settimana. Con un traguardo ha anche le tappe per arrivarci. */
export const hobby = pgTable(
  "hobby",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    goal: text("goal"),
    deadline: day("deadline"),
    weekly: integer("weekly").notNull(),
    stages: jsonb("stages").$type<Stage[]>(),
    streak: integer("streak").notNull().default(0),
    best: integer("best").notNull().default(0),
    /** Primo giorno non ancora chiuso: un lunedì, oppure il giorno in cui è nato. */
    openFrom: day("open_from").notNull(),
    finishedOn: day("finished_on"),
    createdAt: createdAt(),
  },
  (t) => [index("hobby_user_idx").on(t.userId)],
);

/** Com'è finita ogni settimana di un hobby. Si salva perché cambiare le ore non deve riscrivere il passato. */
export const hobbyWeek = pgTable(
  "hobby_week",
  {
    hobbyId: text("hobby_id")
      .notNull()
      .references(() => hobby.id, { onDelete: "cascade" }),
    week: day("week").notNull(),
    target: integer("target").notNull(),
    minutes: integer("minutes").notNull(),
  },
  (t) => [primaryKey({ columns: [t.hobbyId, t.week] })],
);

export const hobbySession = pgTable(
  "hobby_session",
  {
    id: id(),
    userId: userId(),
    hobbyId: text("hobby_id")
      .notNull()
      .references(() => hobby.id, { onDelete: "cascade" }),
    day: day("day").notNull(),
    stage: text("stage"),
    status: text("status").$type<"attiva" | "fatto">().notNull().default("attiva"),
    seconds: integer("seconds").notNull().default(0),
    runningSince: at("running_since"),
    createdAt: createdAt(),
  },
  (t) => [
    index("hobby_session_idx").on(t.hobbyId, t.day),
    uniqueIndex("hobby_session_open_idx").on(t.hobbyId).where(sql`${t.status} = 'attiva'`),
  ],
);

export const pushSubscription = pgTable(
  "push_subscription",
  {
    endpoint: text("endpoint").primaryKey(),
    userId: userId(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_user_idx").on(t.userId)],
);

export const notification = pgTable(
  "notification",
  { id: id(), userId: userId(), key: text("key").notNull(), sentAt: at("sent_at").notNull().defaultNow() },
  (t) => [uniqueIndex("notification_once_idx").on(t.userId, t.key)],
);

export type SimulationQuestion = { topicId: string; topicTitle: string; question: string; answer: string };
export type SimulationJudgment = "giusta" | "parziale" | "sbagliata";
export type SimulationCheck = SimulationQuestion & { given: string; verdict: SimulationJudgment; note: string };

export const examSimulation = pgTable(
  "exam_simulation",
  {
    id: id(),
    userId: userId(),
    examId: text("exam_id")
      .notNull()
      .references(() => exam.id, { onDelete: "cascade" }),
    status: text("status").$type<"attiva" | "consegnata" | "valutata">().notNull().default("attiva"),
    questions: jsonb("questions").$type<SimulationQuestion[]>().notNull(),
    answers: jsonb("answers").$type<string[]>().notNull(),
    answersRev: integer("answers_rev").notNull().default(0),
    checks: jsonb("checks").$type<SimulationCheck[]>(),
    grade: integer("grade"),
    startedAt: at("started_at").notNull().defaultNow(),
    gradingAt: at("grading_at"),
    endedAt: at("ended_at"),
  },
  (t) => [
    index("exam_simulation_user_exam_idx").on(t.userId, t.examId, t.startedAt),
    uniqueIndex("exam_simulation_one_open_idx").on(t.examId).where(sql`${t.status} != 'valutata'`),
  ],
);
