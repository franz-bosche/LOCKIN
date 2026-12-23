import type { ReactNode } from "react";
import { Nav } from "@/components/nav";
import { requireMember } from "@/lib/user";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { profile } = await requireMember();
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex-1 md:has-[+nav]:pl-52">{children}</div>
      <Nav study={profile.study} />
    </div>
  );
}
