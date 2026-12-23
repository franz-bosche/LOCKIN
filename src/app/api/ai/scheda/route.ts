import { eq } from "drizzle-orm";
import { z } from "zod";
import { aiConnection, db } from "@/db";
import { ask } from "@/lib/ai/client";
import { GYM_PHOTO, GYM_RULES, GYM_SHEET, quote, sheetSchema } from "@/lib/ai/prompts";
import { imageSchema, post } from "@/lib/api";
import { loadArea } from "@/lib/areas-db";
import { UserError } from "@/lib/errors";
import { sheetFromAi } from "@/lib/gym";
import { EQUIPMENT, GOALS, LEVELS } from "@/lib/gym-options";

export const maxDuration = 300;

const body = z.union([
  z.object({ images: z.array(imageSchema).min(1).max(4) }),
  z.object({ goal: z.enum(GOALS), level: z.enum(LEVELS), equipment: z.enum(EQUIPMENT), injuries: z.string().max(500) }),
]);

/** Restituisce una scheda da rivedere: niente viene salvato, né le foto né gli infortuni. */
export const POST = post(body, async (m, data) => {
  const gym = await loadArea(m.userId, "palestra", m.today);
  if (!gym) throw new UserError("Prima scegli i giorni.");
  if ("images" in data) {
    const [ai] = await db.select({ vision: aiConnection.vision }).from(aiConnection).where(eq(aiConnection.userId, m.userId));
    if (ai && !ai.vision) throw new UserError("La tua AI non legge le foto. Scrivi la scheda a mano.");
  }
  const { workouts } = await ask(m.userId, {
    rules: GYM_RULES,
    schema: sheetSchema,
    ...("images" in data
      ? { instructions: GYM_PHOTO, prompt: `Foto: ${data.images.length}`, images: data.images }
      : {
          instructions: GYM_SHEET,
          prompt: [
            `Obiettivo: ${data.goal}`,
            `Esperienza: ${data.level}`,
            `Attrezzatura: ${data.equipment}`,
            `Allenamenti a settimana: ${gym.days.length}. Allenamenti diversi da creare: ${Math.min(gym.days.length, 4)}`,
            `Durata di ogni allenamento: ${gym.minutes} minuti`,
            `Dolori o infortuni:\n${quote("infortuni", data.injuries.trim() || "nessuno")}`,
          ].join("\n"),
        }),
  });
  const text = sheetFromAi(workouts);
  if (!text) throw new UserError("images" in data ? "Non ho trovato una scheda in queste foto. Riprova con più luce o scrivila a mano." : "La tua AI non ha creato la scheda. Riprova.");
  return Response.json({ text });
});
