"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const STUDY = [
  { href: "/oggi", label: "Oggi", also: ["/progressi"] },
  { href: "/esami", label: "Esami", also: ["/argomento", "/simulazione"] },
  { href: "/ripasso", label: "Ripasso", also: [] },
  { href: "/impostazioni", label: "Impostazioni", also: [] },
];

/** Per chi non studia: meno voci, stessa barra. */
const NO_STUDY = [
  { href: "/oggi", label: "Oggi", also: [] },
  { href: "/palestra", label: "Palestra", also: [] },
  { href: "/impostazioni", label: "Impostazioni", also: [] },
];

function NavLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? "animate-pulse opacity-70" : undefined}>{label}</span>;
}

export function Nav({ study }: { study: boolean }) {
  const path = usePathname();
  if (path.startsWith("/sessione") || path.startsWith("/allenamento")) return null;
  return (
    <nav aria-label="Principale" className="sticky bottom-0 z-10 border-t-2 border-line bg-bg pb-[env(safe-area-inset-bottom)] transition-colors duration-300 md:fixed md:inset-y-0 md:left-0 md:w-52 md:border-t-0 md:border-r-2 md:pt-8">
      <ul className="mx-auto flex max-w-2xl justify-between px-1 min-[22.5rem]:px-3 md:flex-col md:px-6">
        {(study ? STUDY : NO_STUDY).map((i) => {
          const active = [i.href, ...i.also].some((p) => path.startsWith(p));
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined} className={`flex min-h-14 items-center px-1 min-[22.5rem]:px-2 md:px-0 md:text-xl ${active ? "font-extrabold" : "font-medium text-soft"}`}>
                <NavLabel label={i.label} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
