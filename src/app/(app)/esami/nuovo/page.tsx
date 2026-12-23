import type { Metadata } from "next";
import { ExamForm } from "@/components/exam-form";
import { Page } from "@/components/ui";
import { addDays } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Nuovo esame" };

export default async function NewExam() {
  const { today } = await requireMember();
  return (
    <Page>
      <h1 className="title mb-8">Nuovo esame</h1>
      <ExamForm min={addDays(today, 1)} />
    </Page>
  );
}
