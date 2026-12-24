import type { Metadata } from "next";
import { HobbyForm } from "@/components/hobby-form";
import { ButtonLink, Notice, Page } from "@/components/ui";
import { db } from "@/db";
import { countAreas, FULL, MAX_AREAS } from "@/lib/hobby-db";
import { addDays } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Nuovo hobby" };

export default async function NewHobby() {
  const { user, today } = await requireMember();
  const full = (await countAreas(db, user.id, today)) >= MAX_AREAS;
  return (
    <Page>
      <h1 className="title mb-8">Nuovo hobby</h1>
      {full ? (
        <div className="space-y-6">
          <Notice>{FULL}</Notice>
          <ButtonLink href="/hobby" kind="secondary">
            Torna agli hobby
          </ButtonLink>
        </div>
      ) : (
        <HobbyForm min={addDays(today, 1)} />
      )}
    </Page>
  );
}
