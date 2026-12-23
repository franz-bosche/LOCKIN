"use client";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

export function Tabs({ items, label }: { label: string; items: { name: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  function move(e: KeyboardEvent) {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (active + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (active - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    document.getElementById(`${id}-t${next}`)?.focus();
  }
  return (
    <div>
      <div role="tablist" aria-label={label} onKeyDown={move} className="flex gap-6 overflow-x-auto border-b-2 border-line">
        {items.map((item, i) => (
          <button
            key={item.name}
            id={`${id}-t${i}`}
            role="tab"
            type="button"
            aria-selected={i === active}
            aria-controls={`${id}-p${i}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`-mb-0.5 min-h-12 shrink-0 border-b-4 text-lg ${i === active ? "border-fg font-extrabold" : "border-transparent text-soft"}`}
          >
            {item.name}
          </button>
        ))}
      </div>
      {items.map((item, i) => (
        <div key={item.name} id={`${id}-p${i}`} role="tabpanel" aria-labelledby={`${id}-t${i}`} hidden={i !== active} className="pt-6">
          {item.content}
        </div>
      ))}
    </div>
  );
}
