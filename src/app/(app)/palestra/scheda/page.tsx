import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { removeGymSheet } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { SheetEditor } from "@/components/sheet-editor";
import { Page } from "@/components/ui";
import { aiConnection, db } from "@/db";
import { loadArea } from "@/lib/areas-db";
import { sheetText } from "@/lib/gym";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Scheda" };

export default async function Sheet() {
  const { user, today } = await requireMember();
  const [gym, [ai]] = await Promise.all([
    loadArea(user.id, "palestra", today),
    db.select({ provider: aiConnection.provider }).from(aiConnection).where(eq(aiConnection.userId, user.id)),
  ]);
  if (!gym) redirect("/palestra");
  return (
    <Page>
      <Link href="/palestra" className="mb-6 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
        Torna alla palestra
      </Link>
      <h1 className="title mb-8">La scheda</h1>
      <SheetEditor initial={gym.sheet ? sheetText(gym.sheet) : ""} ai={Boolean(ai)} days={gym.days.length} minutes={gym.minutes} />
      {gym.sheet && (
        <div className="mt-10 border-t-2 border-line pt-6">
          <ActionButton kind="plain" action={removeGymSheet} confirm="Tocca ancora per toglierla">
            Togli la scheda
          </ActionButton>
        </div>
      )}
    </Page>
  );
}
