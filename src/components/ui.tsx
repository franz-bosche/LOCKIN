import Link from "next/link";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";

type Kind = "primary" | "secondary" | "plain";
const KIND: Record<Kind, string> = {
  primary: "bg-action text-on-action font-bold min-h-15 px-5 w-full",
  secondary: "border-2 border-fg text-fg font-semibold min-h-13 px-5",
  plain: "text-fg font-semibold underline underline-offset-4 decoration-2 min-h-11",
};
const base = "inline-flex items-center justify-between gap-3 text-left text-lg leading-tight py-2 disabled:opacity-50 disabled:cursor-not-allowed active:translate-y-px";

export function Button({ kind = "primary", className = "", busy, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: string | false }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || Boolean(busy)} aria-busy={Boolean(busy)} className={`${base} ${KIND[kind]} ${className}`}>
      {busy || children}
    </button>
  );
}

export function ButtonLink({ href, kind = "primary", className = "", children, external }: { href: string; kind?: Kind; className?: string; children: ReactNode; external?: boolean }) {
  const cls = `${base} ${KIND[kind]} ${className}`;
  return external ? (
    <a href={href} className={cls}>
      {children}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

export function Notice({ children, tone = "alarm" }: { children: ReactNode; tone?: "alarm" | "done" }) {
  if (!children) return null;
  return (
    <p role={tone === "alarm" ? "alert" : "status"} className={`border-l-4 pl-3 py-1 font-semibold ${tone === "alarm" ? "border-alarm text-alarm" : "border-done text-done"}`}>
      {children}
    </p>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-base text-soft">{hint}</span>}
    </label>
  );
}

const FAR = 60;

/** I giorni che mancano: più l'esame è vicino, più il numero è largo e pesante. */
export function DaysLeft({ days }: { days: number }) {
  const p = 1 - Math.min(FAR, Math.max(0, days - 1)) / FAR;
  return (
    <div className="pressure" aria-hidden style={{ "--p": p.toFixed(3), "--digits": Math.max(2, String(days).length) } as CSSProperties}>
      <span>{days}</span>
    </div>
  );
}

export function Page({ children, field, className = "" }: { children: ReactNode; field?: "debito"; className?: string }) {
  return (
    <main data-field={field} className={`mx-auto w-full max-w-2xl px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10 ${className}`}>
      {children}
    </main>
  );
}
