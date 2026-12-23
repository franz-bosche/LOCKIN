export type Range = { from: number; to: number };

/** Oltre queste pagine un argomento non entra in una sessione, e nemmeno nel testo che la AI può leggere. */
export const MAX_SPAN = 30;
const BATCH_PAGES = 250;

export const size = (r: Range) => r.to - r.from + 1;

/** Copertine, indici e bibliografie possono restare fuori; un capitolo no. */
const tolerance = (pages: number) => Math.min(20, Math.max(5, Math.round(pages * 0.05)));

/** Tratti di un materiale che nessun argomento copre. Di un argomento troppo lungo contano solo le prime pagine. */
export function missingPages(pages: number, covered: Range[]): Range[] {
  if (pages < 1) return [];
  if (!covered.length) return [{ from: 1, to: pages }];
  const gaps: Range[] = [];
  let next = 1;
  for (const r of [...covered].sort((a, b) => a.from - b.from)) {
    if (r.from > next) gaps.push({ from: next, to: r.from - 1 });
    next = Math.max(next, Math.min(r.to, r.from + MAX_SPAN - 1) + 1);
  }
  if (next <= pages) gaps.push({ from: next, to: pages });
  return gaps.filter((g) => size(g) > tolerance(pages));
}

/** Divide un intervallo in pezzi quasi uguali, lunghi al massimo `max` pagine. */
export function slice(r: Range, max = MAX_SPAN): Range[] {
  const parts = Math.ceil(size(r) / max);
  const at = (i: number) => r.from + Math.round((size(r) * i) / parts);
  return Array.from({ length: parts }, (_, i) => ({ from: at(i), to: at(i + 1) - 1 }));
}

/** Raggruppa i tratti in richieste abbastanza piccole da far vedere alla AI un pezzo utile di ogni pagina. */
export function batches<T extends Range>(ranges: T[], max = BATCH_PAGES): T[][] {
  const out: T[][] = [];
  let room = 0;
  for (const range of ranges)
    for (const piece of slice(range, max).map((p) => ({ ...range, ...p }))) {
      if (!out.length || size(piece) > room) {
        out.push([]);
        room = max;
      }
      out.at(-1)!.push(piece);
      room -= size(piece);
    }
  return out;
}

/** Scarta gli argomenti che ripetono pagine già coperte da altri più precisi. Mantiene l'ordine. */
export function withoutRepeats<T extends Range & { material: number }>(topics: T[]): T[] {
  const seen = new Set<string>();
  const kept = new Set<T>();
  for (const t of [...topics].sort((a, b) => size(a) - size(b))) {
    const pages = Array.from({ length: size(t) }, (_, i) => `${t.material}:${t.from + i}`);
    if (pages.filter((p) => seen.has(p)).length > pages.length / 2) continue;
    pages.forEach((p) => seen.add(p));
    kept.add(t);
  }
  return topics.filter((t) => kept.has(t));
}
