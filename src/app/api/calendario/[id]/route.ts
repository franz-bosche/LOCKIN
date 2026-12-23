import { failure } from "@/lib/api";
import { icsContentDisposition } from "@/lib/calendar";
import { calendarForExam } from "@/lib/study";
import { findMember, getUser } from "@/lib/user";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUser();
    if (!user) return Response.json({ error: "Sessione scaduta. Rientra." }, { status: 401 });
    const m = await findMember(user.id);
    if (!m) return Response.json({ error: "Completa prima il profilo." }, { status: 403 });
    const { id } = await params;
    const { examName, ics } = await calendarForExam(user.id, id, m.today, m.profile.mainTime, m.profile.timeZone);
    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": icsContentDisposition(examName),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
