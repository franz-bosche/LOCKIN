import { expect, test } from "vitest";
import { canonicalRedirects } from "@/lib/canonical";

const VERCEL_PROJECT_PRODUCTION_URL = "lock-in.example";

test.each(["production", "preview"])("in %s porta all'indirizzo principale", (VERCEL_ENV) => {
  const [rule] = canonicalRedirects({ VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL });
  expect(rule.destination).toBe("https://lock-in.example/:path");
  expect(rule.missing[0].value).toBe("lock-in\\.example");
  expect(rule.permanent).toBe(false);
});

test("lo sviluppo resta dov'è", () => {
  expect(canonicalRedirects({ VERCEL_ENV: "development", VERCEL_PROJECT_PRODUCTION_URL })).toEqual([]);
  expect(canonicalRedirects({})).toEqual([]);
});
