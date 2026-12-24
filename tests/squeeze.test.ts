import { expect, it } from "vitest";
import { squeezeDay, squeezeFloor } from "@/lib/squeeze";

const t = (id: string, minutes: number, must = false) => ({ id, minutes, floor: squeezeFloor(minutes, minutes), must });
const many = (n: number, minutes: number) => Array.from({ length: n }, (_, i) => t(`${i}`, minutes));
const total = (tasks: ReturnType<typeof t>[], r: ReturnType<typeof squeezeDay>) => tasks.filter((x) => !r.slide.includes(x.id)).reduce((n, x) => n + (r.minutes.get(x.id) ?? x.minutes), 0);

it("8 ore dopo un salto tornano 4, senza perdere argomenti", () => {
  const tasks = many(8, 60);
  const r = squeezeDay(tasks, 240);
  expect(r.slide).toEqual([]);
  expect(total(tasks, r)).toBe(240);
});
it("se ci sta non tocca niente", () => {
  expect(squeezeDay(many(4, 60), 240)).toEqual({ minutes: new Map(), slide: [] });
});
it("accorcia solo quanto serve", () => {
  const tasks = many(5, 60);
  const r = squeezeDay(tasks, 240);
  expect(r.slide).toEqual([]);
  expect(total(tasks, r)).toBeLessThanOrEqual(240);
  expect(total(tasks, r)).toBeGreaterThanOrEqual(215);
});
it("oltre il doppio sfora al massimo di mezz'ora e il resto slitta, partendo dal fondo", () => {
  const tasks = many(12, 60);
  const r = squeezeDay(tasks, 240);
  expect(total(tasks, r)).toBe(270);
  expect(r.slide).toEqual(["9", "10", "11"]);
});
it("quello già fatto oggi conta, e nel giorno libero non si studia", () => {
  expect(total(many(4, 60), squeezeDay(many(4, 60), 240, 120))).toBeLessThanOrEqual(120);
  expect(squeezeDay(many(2, 60), 0).slide).toEqual(["0", "1"]);
  expect(squeezeDay([t("a", 60, true), t("b", 60)], 0).slide).toEqual(["b"]);
});
it("un argomento già accorciato non si dimezza di nuovo", () => {
  expect(squeezeFloor(30, 60)).toBe(30);
  expect(squeezeFloor(60, 60)).toBe(30);
  expect(squeezeFloor(10, 15)).toBe(10);
});
it("un solo impegno più lungo della giornata resta", () => {
  expect(squeezeDay([t("a", 180)], 30)).toEqual({ minutes: new Map([["a", 90]]), slide: [] });
});
