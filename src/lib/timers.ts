import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { activity, db, hobbySession, studySession } from "@/db";

export const MAX_STRETCH_SECONDS = 3 * 3600;

type Writer = Pick<typeof db, "update">;

const stopped = (t: typeof studySession | typeof activity | typeof hobbySession) => ({
  seconds: sql`${t.seconds} + least(${MAX_STRETCH_SECONDS}::int, greatest(0, floor(extract(epoch from now() - ${t.runningSince}))))::int`,
  runningSince: null,
});

/** Un timer alla volta: lo stesso tempo non può valere per due cose. Ferma tutti quelli in corso. */
export async function stopTimers(tx: Writer, userId: string) {
  for (const t of [studySession, activity, hobbySession] as const)
    await tx.update(t).set(stopped(t)).where(and(eq(t.userId, userId), eq(t.status, "attiva"), isNotNull(t.runningSince)));
}
