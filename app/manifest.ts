import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Watcher Pisos", short_name: "Watcher Pisos",
    description: "Seguimiento de anuncios inmobiliarios.",
    start_url: "/", scope: "/", display: "standalone", lang: "es",
    background_color: "#f6f4ee", theme_color: "#f6f4ee",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
