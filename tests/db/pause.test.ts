import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, pause, profile, user } from "@/db";
import { localNow } from "@/lib/time";

const { day: today } = localNow(new Date(), "Europe/Rome");
let currentUserId = "";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/user", () => ({
  requireUser: vi.fn(),
  requireMember: vi.fn(async () => ({
    user: { id: currentUserId },
    profile: { weekly: Array(7).fill(120) },
    today,
    minutes: 9 * 60,
  })),
}));

import { startPause } from "@/app/actions";

beforeEach(async () => {
  await db.delete(user);
});

describe("startPause", () => {
  it("due richieste simultanee creano una sola pausa", async () => {
    currentUserId = "u-pause";
    await db.insert(user).values({ id: currentUserId, name: "", email: "pause@example.com" });
    await db.insert(profile).values({ userId: currentUserId, mainTime: "15:00", weekly: Array(7).fill(120), openFrom: today });

    // Due connessioni già aperte: altrimenti la seconda richiesta parte in ritardo e la gara non avviene.
    await Promise.all([db.execute(sql`select pg_sleep(0.05)`), db.execute(sql`select pg_sleep(0.05)`)]);

    const results = await Promise.all([startPause(3), startPause(3)]);

    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(results.filter((r) => r.error === "Sei già in pausa.")).toHaveLength(1);
    expect(await db.select().from(pause).where(eq(pause.userId, currentUserId))).toHaveLength(1);
  });
});
