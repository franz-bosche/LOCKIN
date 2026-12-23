import { z } from "zod";
import { post } from "@/lib/api";
import { splitAndPlan } from "@/lib/study";

export const maxDuration = 300;
export const POST = post(z.object({ examId: z.string() }), (m, { examId }) => splitAndPlan(m, examId));
