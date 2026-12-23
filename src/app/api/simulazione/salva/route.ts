import { z } from "zod";
import { post } from "@/lib/api";
import { saveSimulationAnswers } from "@/lib/simulation-db";

export const POST = post(
  z.object({
    simulationId: z.string(),
    answers: z.array(z.string().max(4000)).min(1).max(10),
    rev: z.number().int().min(1),
  }),
  (m, { simulationId, answers, rev }) => saveSimulationAnswers(m.userId, simulationId, answers, rev),
);
