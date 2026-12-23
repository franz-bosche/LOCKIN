import { count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, material } from "@/db";
import { post } from "@/lib/api";
import { UserError } from "@/lib/errors";
import { ownExam } from "@/lib/study";

const MAX_CHARS = 3_000_000;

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
    const [have] = await db
      .select({ n: count(), size: sql<number>`coalesce(sum(length(${material.pages}::text)), 0)::int` })
      .from(material)
      .where(eq(material.examId, examId));
    if (have!.n >= 40 || have!.size + size > MAX_CHARS * 3) throw new UserError("Hai raggiunto il limite di materiali per questo esame.");
    await db.insert(material).values({ userId: m.userId, examId, name, kind, pages: clean });
  },
);
