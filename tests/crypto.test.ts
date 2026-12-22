import { beforeEach, expect, it } from "vitest";
import { decrypt, encrypt } from "@/lib/crypto";

beforeEach(() => {
  process.env.LOCKIN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});

it("cifra e riapre, con risultati sempre diversi", () => {
  const a = encrypt("sk-segreta", "utente-1");
  expect(a).not.toContain("segreta");
  expect(a).not.toBe(encrypt("sk-segreta", "utente-1"));
  expect(decrypt(a, "utente-1")).toBe("sk-segreta");
});

it("non si apre per un altro utente né se manomessa", () => {
  const a = encrypt("sk-segreta", "utente-1");
  expect(() => decrypt(a, "utente-2")).toThrow();
  const parts = a.split(".");
  parts[3] = Buffer.from("altro-testo").toString("base64url");
  expect(() => decrypt(parts.join("."), "utente-1")).toThrow();
});

it("rifiuta una chiave della lunghezza sbagliata", () => {
  process.env.LOCKIN_ENCRYPTION_KEY = "corta";
  expect(() => encrypt("x", "u")).toThrow(/32 byte/);
});
