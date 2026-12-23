import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ServiceWorker } from "@/components/service-worker";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Lock In", template: "%s | Lock In" },
  description: "Prepara i tuoi esami e ti sta addosso finché non li dai.",
  appleWebApp: { capable: true, title: "Lock In", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#1c0a0e", viewportFit: "cover", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
