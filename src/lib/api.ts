import "server-only";
import { z } from "zod";
import { AiError } from "./ai/errors";
import { UserError } from "./errors";
import type { Member } from "./study";
import { getUser, requireMember } from "./user";

export function failure(error: unknown) {
  if (error instanceof AiError) return Response.json({ error: error.message, kind: error.kind }, { status: 502 });
  if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof z.ZodError || error instanceof SyntaxError) return Response.json({ error: "Dati non validi." }, { status: 400 });
  console.error(error);
  return Response.json({ error: "Qualcosa si è rotto da parte nostra. Riprova." }, { status: 500 });
}

/** Rotta POST in JSON per utenti con profilo: controlla accesso e dati, traduce gli errori. */
export function post<S extends z.ZodType>(schema: S, run: (m: Member, data: z.infer<S>) => Promise<Response | void>) {
  return async (request: Request) => {
    try {
      if (!(await getUser())) return Response.json({ error: "Sessione scaduta. Rientra." }, { status: 401 });
      const m = await requireMember();
      const data = schema.parse(await request.json());
      const response = await run({ userId: m.user.id, today: m.today, minutes: m.minutes, weekly: m.profile.weekly }, data);
      return response ?? Response.json({ ok: true });
    } catch (error) {
      return failure(error);
    }
  };
}

export const imageSchema = z.object({
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  base64: z.base64().max(2_000_000),
});
