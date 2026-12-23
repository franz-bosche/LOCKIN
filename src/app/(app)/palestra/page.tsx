import type { Metadata } from "next";
import { removeGym } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { GymForm } from "@/components/gym-form";
import { Page } from "@/components/ui";
import { loadArea } from "@/lib/areas-db";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Palestra" };

export default async function Gym() {
  const { user, today } = await requireMember();
  const gym = await loadArea(user.id, "palestra", today);
  return (
    <Page>
      <h1 className="title mb-4">Palestra</h1>
      <p className="mb-8 max-w-[50ch] text-soft">
        Se salti, la serie va a zero e l&apos;allenamento slitta al primo giorno libero. Mai due nello stesso giorno.
      </p>
      <GymForm active={Boolean(gym)} initial={gym ?? { days: [0, 2, 4], time: "18:00", minutes: 60 }} />
      {gym && (
        <div className="mt-10 border-t-2 border-line pt-6">
          <ActionButton kind="plain" action={removeGym} confirm="Tocca ancora: perdi la serie">
            Togli la palestra
          </ActionButton>
        </div>
      )}
    </Page>
  );
}
