import type { Metadata } from "next";
import Link from "next/link";
import { streakLine, weekLine } from "@/components/hobby-cards";
import { ButtonLink, Page } from "@/components/ui";
import { loadHobbies } from "@/lib/hobby-db";
import { formatDay } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Hobby" };

export default async function Hobbies() {
  const { user, today } = await requireMember();
  const hobbies = await loadHobbies(user.id, today);
  return (
    <Page>
      <h1 className="title mb-4">Hobby</h1>
      <p className="mb-8 max-w-[50ch] text-soft">Ore da fare ogni settimana, nei giorni che vuoi. Se non le chiudi entro domenica, la serie riparte da zero.</p>
      {hobbies.length > 0 && (
        <ul className="mb-8">
          {hobbies.map((h) => (
            <li key={h.id} className="border-t-2 border-line py-5">
              <Link href={`/hobby/${h.id}`} className="heading underline underline-offset-4">
                {h.name}
              </Link>
              {h.goal && <p className="mt-1">{h.goal}</p>}
              <p className={`mt-1 ${h.finishedOn ? "text-done" : "text-soft"}`}>{h.finishedOn ? `Raggiunto ${formatDay(h.finishedOn)}.` : `${weekLine(h)} ${streakLine(h)}`}</p>
            </li>
          ))}
        </ul>
      )}
      <ButtonLink href="/hobby/nuovo" kind={hobbies.length ? "secondary" : "primary"}>
        Aggiungi un hobby
      </ButtonLink>
    </Page>
  );
}
