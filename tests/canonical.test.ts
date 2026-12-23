import { expect, test } from "vitest";
import { canonicalRedirects } from "@/lib/canonical";

const VERCEL_PROJECT_PRODUCTION_URL = "lock-in.example";

test("in produzione porta all'indirizzo principale", () => {
  const [rule] = canonicalRedirects({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL });
  expect(rule.destination).toBe("https://lock-in.example/:path");
  expect(rule.missing[0].value).toBe("lock-in\\.example");
  expect(rule.permanent).toBe(false);
});

test("anteprime e sviluppo restano dove sono", () => {
  expect(canonicalRedirects({ VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL })).toEqual([]);
  expect(canonicalRedirects({})).toEqual([]);
});
