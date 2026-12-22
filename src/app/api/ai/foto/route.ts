import { z } from "zod";
import { imageSchema, post } from "@/lib/api";
import { ask } from "@/lib/ai/client";
import { PHOTO, photoSchema } from "@/lib/ai/prompts";

export const maxDuration = 300;

/** Trascrive gli appunti fotografati. Le foto non vengono salvate. */
export const POST = post(z.object({ images: z.array(imageSchema).min(1).max(4) }), async (m, { images }) => {
  const { pages } = await ask(m.userId, { instructions: PHOTO, prompt: `Foto: ${images.length}`, images, schema: photoSchema });
  return Response.json({ pages });
});
