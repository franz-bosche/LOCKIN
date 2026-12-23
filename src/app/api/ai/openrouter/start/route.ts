import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { VERIFIER_COOKIE } from "@/lib/ai/openrouter-cookie";
import { baseUrl } from "@/lib/env";
import { requireUser } from "@/lib/user";



/** Collegamento con un clic (OAuth PKCE): il segreto resta in un cookie che la pagina non può leggere. */
export async function GET() {
  await requireUser();
  const verifier = randomBytes(48).toString("base64url");
  (await cookies()).set(VERIFIER_COOKIE, verifier, {
    httpOnly: true,
    secure: baseUrl().startsWith("https"),
    sameSite: "lax",
    path: "/api/ai/openrouter",
    maxAge: 600,
  });
  const url = new URL("https://openrouter.ai/auth");
  url.searchParams.set("callback_url", `${baseUrl()}/api/ai/openrouter/callback`);
  url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
  url.searchParams.set("code_challenge_method", "S256");
  return NextResponse.redirect(url);
}
