import type { Metadata, Viewport } from "next";
import { PwaLifecycle } from "./components/pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Watcher Pisos", template: "%s · Watcher Pisos" },
  description: "Seguimiento de anuncios inmobiliarios.",
  applicationName: "Watcher Pisos",
  robots: { index: false, follow: false },
  icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
  appleWebApp: { capable: true, title: "Watcher Pisos", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#f6f4ee", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body>{children}<PwaLifecycle /></body></html>;
}
