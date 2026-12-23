import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { saveConnection } from "@/lib/ai/connection";
import { PROVIDERS } from "@/lib/ai/providers";
import { baseUrl } from "@/lib/env";
import { requireUser } from "@/lib/user";
import { VERIFIER_COOKIE } from "@/lib/ai/openrouter-cookie";

export async function GET(request: NextRequest) {
  const user = await requireUser();
  const back = (esito: "ok" | "errore") => NextResponse.redirect(new URL(`/collega?esito=${esito}`, baseUrl()));

  const jar = await cookies();
  const verifier = jar.get(VERIFIER_COOKIE)?.value;
  jar.delete({ name: VERIFIER_COOKIE, path: "/api/ai/openrouter" });
  const code = request.nextUrl.searchParams.get("code");
  if (!code || !verifier) return back("errore");

  try {
    const response = await fetch("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
      signal: AbortSignal.timeout(15_000),
    });
    const { key } = (await response.json()) as { key?: unknown };
    if (!response.ok || typeof key !== "string" || !key.trim()) return back("errore");
    await saveConnection(user.id, { provider: "openrouter", apiKey: key.trim(), model: PROVIDERS.openrouter.model });
    return back("ok");
  } catch {
    return back("errore");
  }
}
