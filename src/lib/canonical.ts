type Env = Record<string, string | undefined>;

/**
 * Il sito è uno solo: accesso, dati, installazione e notifiche valgono sull'indirizzo principale.
 * Chi apre una pagina da un altro indirizzo viene portato lì. Vale anche per le anteprime, che hanno un altro database.
 */
export function canonicalRedirects(env: Env = process.env) {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!host || (env.VERCEL_ENV !== "production" && env.VERCEL_ENV !== "preview")) return [];
  return [
    {
      source: "/:path((?!api/).*)",
      missing: [{ type: "host" as const, value: host.replaceAll(".", "\\.") }],
      destination: `https://${host}/:path`,
      permanent: false,
    },
  ];
}
