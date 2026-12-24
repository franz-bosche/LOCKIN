import { loadWeeks } from "@/lib/week-db";
import { hasWeek, verdict } from "@/lib/week";
import { weekday, type Day } from "@/lib/time";
import { ButtonLink } from "./ui";

/** Il lunedì, in fondo a Oggi: com'è andata la settimana appena chiusa. */
export async function WeekNote({ userId, today, timeZone }: { userId: string; today: Day; timeZone: string }) {
  if (weekday(today) !== 0) return null;
  const { areas } = await loadWeeks(userId, today, timeZone);
  if (!hasWeek(areas)) return null;
  return (
    <section className="mt-12 border-t-2 border-line pt-8">
      <h2 className="heading">La settimana scorsa</h2>
      <p className="mt-2 mb-5">{verdict(areas)}</p>
      <ButtonLink href="/settimana" kind="secondary">
        Apri il riepilogo
      </ButtonLink>
    </section>
  );
}
