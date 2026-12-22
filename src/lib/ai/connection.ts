import "server-only";
import { aiConnection, db } from "@/db";
import { encrypt } from "../crypto";
import type { Provider } from "./providers";

export async function saveConnection(userId: string, c: { provider: Provider; apiKey: string; model: string }) {
  const values = {
    provider: c.provider,
    sealedKey: encrypt(c.apiKey, userId),
    keyHint: c.apiKey.slice(-4),
    model: c.model,
    vision: true,
    updatedAt: new Date(),
  };
  await db.insert(aiConnection).values({ userId, ...values }).onConflictDoUpdate({ target: aiConnection.userId, set: values });
}
