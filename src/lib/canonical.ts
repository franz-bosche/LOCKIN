type Env = Record<string, string | undefined>;

/**
 * Vercel serve la produzione da più indirizzi, ma accesso, installazione e notifiche valgono solo su quello principale.
 * Chi apre una pagina da un altro indirizzo viene portato lì. Le anteprime restano dove sono.
 */
export function canonicalRedirects(env: Env = process.env) {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  if (env.VERCEL_ENV !== "production" || !host) return [];
  return [
    {
      source: "/:path((?!api/).*)",
      missing: [{ type: "host" as const, value: host.replaceAll(".", "\\.") }],
      destination: `https://${host}/:path`,
      permanent: false,
    },
  ];
}
