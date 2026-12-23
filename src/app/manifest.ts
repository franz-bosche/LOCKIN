import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/oggi",
    name: "Lock In",
    short_name: "Lock In",
    description: "Prepara i tuoi esami e ti sta addosso finché non li dai.",
    lang: "it",
    start_url: "/oggi",
    scope: "/",
    display: "standalone",
    background_color: "#1c0a0e",
    theme_color: "#1c0a0e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
