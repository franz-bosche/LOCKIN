import { z } from "zod";
import { post } from "@/lib/api";
import { prepareTopic } from "@/lib/study";

export const maxDuration = 300;
export const POST = post(z.object({ topicId: z.string() }), (m, { topicId }) => prepareTopic(m.userId, topicId));
