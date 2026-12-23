import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "./user";

/** Solo l'indirizzo in OWNER_EMAIL, e solo se verificato. Senza la variabile non entra nessuno. */
export function isOwner(user: { email: string; emailVerified: boolean }) {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(owner) && user.emailVerified && user.email.toLowerCase() === owner;
}

/** Per chiunque altro la pagina non esiste. */
export async function requireOwner() {
  const user = await requireUser();
  if (!isOwner(user)) notFound();
  return user;
}
