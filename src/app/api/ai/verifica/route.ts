import { z } from "zod";
import { imageSchema, post } from "@/lib/api";
import { verifySession } from "@/lib/study";

export const maxDuration = 300;

/** Corregge le risposte. La foto passa dall'AI e non viene salvata. */
export const POST = post(
  z.object({ sessionId: z.string(), answers: z.array(z.string().max(3000)).max(10), photo: imageSchema }),
  (m, { sessionId, answers, photo }) => verifySession(m, sessionId, answers, photo),
);
