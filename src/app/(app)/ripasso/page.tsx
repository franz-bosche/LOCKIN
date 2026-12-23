import type { Metadata } from "next";
import { Review } from "@/components/review";
import { ButtonLink, Page } from "@/components/ui";
import { dueCards } from "@/lib/study";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Ripasso" };

export default async function ReviewPage() {
  const { user } = await requireMember();
  const cards = await dueCards(user.id);
  return (
    <Page>
      {cards.length ? (
        <Review key={cards[0]!.id} cards={cards} />
      ) : (
        <>
          <h1 className="title mb-4">Niente da ripassare</h1>
          <p className="mb-8 max-w-[42ch] text-soft">Le carte arrivano qui quando superi la verifica di un argomento, poi tornano nei giorni giusti.</p>
          <ButtonLink href="/oggi">Torna a oggi</ButtonLink>
        </>
      )}
    </Page>
  );
}
