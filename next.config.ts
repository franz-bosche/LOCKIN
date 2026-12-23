import type { NextConfig } from "next";
import { canonicalRedirects } from "./src/lib/canonical";

const config: NextConfig = {
  poweredByHeader: false,
  redirects: async () => canonicalRedirects(),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Lockin-Version", value: process.env.VERCEL_GIT_COMMIT_SHA || "locale" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "microphone=(), geolocation=()" },
        ],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
};

export default config;
