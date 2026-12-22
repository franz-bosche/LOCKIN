import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key() {
  const raw = Buffer.from(process.env.LOCKIN_ENCRYPTION_KEY ?? "", "base64");
  if (raw.length !== 32) throw new Error("LOCKIN_ENCRYPTION_KEY deve essere di 32 byte in base64");
  return raw;
}

/** Il contesto (l'id utente) lega il testo cifrato alla sua riga: copiato su un altro utente non si apre. */
export function encrypt(plain: string, context: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv, c.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decrypt(sealed: string, context: string) {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) throw new Error("Formato cifrato non valido");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}
