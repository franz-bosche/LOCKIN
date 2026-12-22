import { z } from "zod";
import { post } from "@/lib/api";
import { talk } from "@/lib/ai/client";
import { TUTOR } from "@/lib/ai/prompts";
import { tutorContext } from "@/lib/study";

export const maxDuration = 300;

const message = z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) });

export const POST = post(z.object({ topicId: z.string(), messages: z.array(message).min(1).max(20) }), async (m, { topicId, messages }) => {
  const context = await tutorContext(m.userId, topicId);
  const stream = await talk(m.userId, `${TUTOR}\n\n${context}`, messages);
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
});
