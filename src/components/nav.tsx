"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/oggi", label: "Oggi", also: ["/progressi"], study: false },
  { href: "/esami", label: "Esami", also: ["/argomento", "/simulazione"], study: true },
  { href: "/ripasso", label: "Ripasso", also: [], study: true },
  { href: "/palestra", label: "Palestra", also: [], study: false },
  { href: "/hobby", label: "Hobby", also: [], study: false },
  { href: "/impostazioni", label: "Impostazioni", also: [], study: false },
];

/** Sul telefono sei scritte non ci stanno: le impostazioni diventano un ingranaggio, con lo stesso nome per chi usa un lettore di schermo. */
function Gear() {
  return (
    <>
      <svg viewBox="0 0 24 24" className="size-6 md:hidden" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="1.5" />
        <path d="M12 6V2.5M12 21.5V18M6 12H2.5M21.5 12H18M7.8 7.8 5.3 5.3M18.7 18.7l-2.5-2.5M7.8 16.2l-2.5 2.5M18.7 5.3l-2.5 2.5" />
      </svg>
      <span className="sr-only md:not-sr-only">Impostazioni</span>
    </>
  );
}

function NavLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? "animate-pulse opacity-70" : undefined}>{label === "Impostazioni" ? <Gear /> : label}</span>;
}

export function Nav({ study }: { study: boolean }) {
  const path = usePathname();
  if (path.startsWith("/sessione") || path.startsWith("/allenamento") || path.startsWith("/hobby/sessione")) return null;
  return (
    <nav aria-label="Principale" className="sticky bottom-0 z-10 border-t-2 border-line bg-bg pb-[env(safe-area-inset-bottom)] transition-colors duration-300 md:fixed md:inset-y-0 md:left-0 md:w-52 md:border-t-0 md:border-r-2 md:pt-8">
      <ul className="mx-auto flex max-w-2xl justify-between px-1 min-[22.5rem]:px-3 md:flex-col md:px-6">
        {ITEMS.filter((i) => study || !i.study).map((i) => {
          const active = [i.href, ...i.also].some((p) => path.startsWith(p));
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined} className={`flex min-h-14 items-center px-1 text-[0.9375rem] min-[22.5rem]:text-base md:px-0 md:text-xl ${active ? "font-extrabold" : "font-medium text-soft"}`}>
                <NavLabel label={i.label} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
