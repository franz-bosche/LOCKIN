import type { Question } from "@/db/schema";
import { TopicCards, type TopicCardItem } from "./cards";
import { Line, Reading } from "./reading";
import { Tabs } from "./tabs";
import { Tutor } from "./tutor";

export function TopicTabs({ topicId, summary, outline, cards, questions }: { topicId: string; summary: string; outline: string; cards: TopicCardItem[]; questions?: Question[] | null }) {
  const flips = (items: { key: string; front: string; back: string }[]) => (
    <ul>
      {items.map((c) => (
        <li key={c.key} className="border-t-2 border-line first:border-t-0">
          <details className="py-3">
            <summary className="min-h-11 text-lg leading-snug font-semibold">
              <Line text={c.front} />
            </summary>
            <p className="mt-2">
              <Line text={c.back} />
            </p>
          </details>
        </li>
      ))}
    </ul>
  );
  return (
    <Tabs
      label="Materiale"
      items={[
        { name: "Riassunto", content: <Reading text={summary} /> },
        { name: "Schema", content: <Reading text={outline} /> },
        { name: "Carte", content: <TopicCards topicId={topicId} cards={cards} /> },
        ...(questions ? [{ name: "Quiz", content: flips(questions.map((q, i) => ({ key: `${i}-${q.question}`, front: q.question, back: q.answer }))) }] : []),
        { name: "Spiegami", content: <Tutor topicId={topicId} /> },
      ]}
    />
  );
}
