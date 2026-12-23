import { count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, material, profile } from "@/db";
import { post } from "@/lib/api";
import { UserError } from "@/lib/errors";
import { ownExam } from "@/lib/study";

const MAX_CHARS = 3_000_000;
/** Il database è gratuito e condiviso: nessuno deve poterlo riempire da solo. */
const MAX_USER_CHARS = 20_000_000;

export const POST = post(
  z.object({
    examId: z.string(),
    name: z.string().trim().min(1).max(200),
    kind: z.enum(["pdf", "foto", "testo"]),
    pages: z.array(z.string().max(100_000)).min(1).max(2000),
  }),
  async (m, { examId, name, kind, pages }) => {
    await ownExam(m.userId, examId);
    // Postgres non accetta il carattere nullo, che alcuni PDF contengono.
    const clean = pages.map((p) => p.replaceAll("\u0000", ""));
    const size = clean.reduce((n, p) => n + p.length, 0);
    if (clean.every((p) => !p.trim())) throw new UserError("In questo file non c'è testo da leggere.");
    if (size > MAX_CHARS) throw new UserError("File troppo lungo. Dividilo e carica solo le parti d'esame.");
    await db.transaction(async (tx) => {
      // Un caricamento alla volta per persona, altrimenti due insieme supererebbero il limite.
      await tx.select({ userId: profile.userId }).from(profile).where(eq(profile.userId, m.userId)).for("update");
      const have = await tx
        .select({ examId: material.examId, n: count(), size: sql<number>`coalesce(sum(length(${material.pages}::text)), 0)::int` })
        .from(material)
        .where(eq(material.userId, m.userId))
        .groupBy(material.examId);
      const here = have.find((h) => h.examId === examId);
      if (here && (here.n >= 40 || here.size + size > MAX_CHARS * 3)) throw new UserError("Hai raggiunto il limite di materiali per questo esame.");
      if (have.reduce((n, h) => n + h.size, 0) + size > MAX_USER_CHARS) throw new UserError("Hai finito lo spazio per i materiali. Elimina un esame che non ti serve più.");
      await tx.insert(material).values({ userId: m.userId, examId, name, kind, pages: clean });
    });
  },
);
