import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExamForm } from "@/components/exam-form";
import { Page } from "@/components/ui";
import { addDays } from "@/lib/time";
import { requireMember } from "@/lib/user";

export const metadata: Metadata = { title: "Nuovo esame" };

export default async function NewExam() {
  const { today, profile } = await requireMember();
  if (!profile.study) redirect("/impostazioni");
  return (
    <Page>
      <h1 className="title mb-8">Nuovo esame</h1>
      <ExamForm min={addDays(today, 1)} />
    </Page>
  );
}
