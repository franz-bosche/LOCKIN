import { expect, test } from "vitest";
import { batches, missingPages, slice, withoutRepeats } from "@/lib/coverage";

test("trova i capitoli lasciati fuori e ignora gli indici", () => {
  expect(missingPages(663, [{ from: 5, to: 24 }, { from: 25, to: 50 }])).toEqual([{ from: 51, to: 663 }]);
  expect(missingPages(100, slice({ from: 4, to: 97 }))).toEqual([]);
  expect(missingPages(2, [])).toEqual([{ from: 1, to: 2 }]);
});

test("un argomento enorme non conta come tutto coperto", () => {
  expect(missingPages(663, [{ from: 1, to: 663 }])).toEqual([{ from: 31, to: 663 }]);
});

test("taglia e raggruppa senza perdere né ripetere pagine", () => {
  const parts = batches([{ from: 1, to: 663, material: 0 }, { from: 1, to: 20, material: 1 }]).flat();
  expect(parts.reduce((n, r) => n + r.to - r.from + 1, 0)).toBe(683);
  expect(slice({ from: 11, to: 80 })).toEqual([{ from: 11, to: 33 }, { from: 34, to: 57 }, { from: 58, to: 80 }]);
});

test("scarta i doppioni e tiene i più precisi", () => {
  const t = (from: number, to: number) => ({ from, to, material: 0 });
  expect(withoutRepeats([t(1, 100), t(1, 20), t(20, 60)])).toEqual([t(1, 20), t(20, 60)]);
});
