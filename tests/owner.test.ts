import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/user", () => ({ requireUser: vi.fn() }));
import { isOwner } from "@/lib/owner";

afterEach(() => vi.unstubAllEnvs());

it("riconosce solo il proprietario con email verificata", () => {
  vi.stubEnv("OWNER_EMAIL", "Capo@example.com");
  expect(isOwner({ email: "capo@example.com", emailVerified: true })).toBe(true);
  expect(isOwner({ email: "capo@example.com", emailVerified: false })).toBe(false);
  expect(isOwner({ email: "altro@example.com", emailVerified: true })).toBe(false);
  vi.stubEnv("OWNER_EMAIL", "");
  expect(isOwner({ email: "", emailVerified: true })).toBe(false);
});
