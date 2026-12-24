import { z } from "zod";
import { ask } from "@/lib/ai/client";
import { HOBBY_RULES, HOBBY_STAGES, quote, stagesSchema } from "@/lib/ai/prompts";
import { post } from "@/lib/api";
import { UserError } from "@/lib/errors";
import { stagesFromAi } from "@/lib/hobby";
import { ownHobby } from "@/lib/hobby-db";
import { formatMinutes } from "@/lib/time";

export const maxDuration = 300;

/** Restituisce le tappe da rivedere: non salva niente. */
export const POST = post(z.object({ hobbyId: z.string(), start: z.string().max(500) }), async (m, { hobbyId, start }) => {
  const h = await ownHobby(m.userId, hobbyId);
  if (!h.goal) throw new UserError("Questo hobby non ha un traguardo.");
  const done = (h.stages ?? []).filter((s) => s.doneOn).map((s) => s.title);
  const { stages } = await ask(m.userId, {
    rules: HOBBY_RULES,
    instructions: HOBBY_STAGES,
    schema: stagesSchema,
    prompt: [
      quote("hobby", h.name),
      quote("traguardo", h.goal),
      quote("punto_di_partenza", start.trim() || "da zero"),
      ...(done.length ? [quote("tappe_gia_chiuse", done.join("\n"))] : []),
      `Tempo: ${formatMinutes(h.weekly)} a settimana. Oggi è il ${m.today}. Scadenza: ${h.deadline ?? "nessuna"}.`,
    ].join("\n"),
  });
  const text = stagesFromAi(stages);
  if (!text) throw new UserError("La tua AI non ha trovato tappe per questo traguardo. Prova a scriverlo in modo più preciso.");
  return Response.json({ text });
});
