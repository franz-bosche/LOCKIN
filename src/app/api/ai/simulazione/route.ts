import { z } from "zod";
import { post } from "@/lib/api";
import { submitAndGradeSimulation } from "@/lib/simulation-db";

export const maxDuration = 300;

export const POST = post(
  z.object({
    simulationId: z.string(),
    answers: z.array(z.string().max(4000)).min(1).max(10).optional(),
  }),
  async (m, { simulationId, answers }) => {
    const res = await submitAndGradeSimulation(m.userId, simulationId, answers);
    return Response.json(res);
  },
);
