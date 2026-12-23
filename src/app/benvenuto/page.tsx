import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ScheduleForm } from "@/components/schedule-form";
import { Page } from "@/components/ui";
import { db, profile } from "@/db";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "I tuoi orari" };

export default async function Welcome() {
  const user = await requireUser();
  const [p] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.userId, user.id));
  if (p) redirect("/oggi");
  return (
    <Page>
      <h1 className="title mb-8">Da dove parti</h1>
      <ScheduleForm mode="nuovo" initial={{ mainTime: "15:00", weekly: [120, 120, 120, 120, 120, 180, 0] }} />
    </Page>
  );
}
