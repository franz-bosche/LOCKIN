export type Outcome = "superato" | "idoneo";
export type ExamResult = { outcome: Outcome; grade: number | null; laude: boolean };
export type Passed = ExamResult & { cfu: number };

export const MAX_CFU = 60;
const PASS = 18;
const TOP = 30;

/** Le scelte del modulo, dal voto più alto. */
export const RESULTS: { value: string; label: string }[] = [
  { value: "30L", label: "30 e lode" },
  ...Array.from({ length: TOP - PASS + 1 }, (_, i) => ({ value: String(TOP - i), label: String(TOP - i) })),
  { value: "ID", label: "Idoneità, senza voto" },
];

export function parseResult(value: string): ExamResult | null {
  if (!RESULTS.some((r) => r.value === value)) return null;
  if (value === "ID") return { outcome: "idoneo", grade: null, laude: false };
  return { outcome: "superato", grade: parseInt(value, 10), laude: value === "30L" };
}

export const resultValue = (r: ExamResult) => (r.outcome === "idoneo" ? "ID" : r.laude ? "30L" : String(r.grade));
export const resultLabel = (r: ExamResult) => (r.outcome === "idoneo" ? "Idoneità" : r.laude ? "30 e lode" : `${r.grade}/30`);

/** Media pesata sui CFU. Le idoneità danno CFU ma non entrano nella media, e la lode vale 30. */
export function summarize(exams: Passed[]) {
  const graded = exams.filter((e) => e.outcome === "superato" && e.grade !== null);
  const weight = graded.reduce((n, e) => n + e.cfu, 0);
  const weighted = weight ? graded.reduce((n, e) => n + e.grade! * e.cfu, 0) / weight : null;
  return {
    count: exams.length,
    cfu: exams.reduce((n, e) => n + e.cfu, 0),
    weighted,
    mean: graded.length ? graded.reduce((n, e) => n + e.grade!, 0) / graded.length : null,
    /** La media riportata in centodecimi. */
    degree: weighted === null ? null : (weighted * 110) / TOP,
  };
}

export const formatAverage = (n: number | null, digits = 2) =>
  n === null ? "–" : n.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
