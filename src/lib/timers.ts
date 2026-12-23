import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { activity, db, studySession } from "@/db";

export const MAX_STRETCH_SECONDS = 3 * 3600;

type Writer = Pick<typeof db, "update">;

/** Un timer alla volta: lo stesso tempo non può valere sia come studio sia come allenamento. */
export const stopStudyTimers = (tx: Writer, userId: string) =>
  tx
    .update(studySession)
    .set({ seconds: sql`${studySession.seconds} + least(${MAX_STRETCH_SECONDS}::int, greatest(0, floor(extract(epoch from now() - ${studySession.runningSince}))))::int`, runningSince: null })
    .where(and(eq(studySession.userId, userId), eq(studySession.status, "attiva"), isNotNull(studySession.runningSince)));

export const stopActivityTimers = (tx: Writer, userId: string) =>
  tx
    .update(activity)
    .set({ seconds: sql`${activity.seconds} + least(${MAX_STRETCH_SECONDS}::int, greatest(0, floor(extract(epoch from now() - ${activity.runningSince}))))::int`, runningSince: null })
    .where(and(eq(activity.userId, userId), eq(activity.status, "attiva"), isNotNull(activity.runningSince)));
