import type { Metadata } from "next";
import { startWebScheduler } from "@/lib/web-scheduler";
import "./globals.css";

export const metadata: Metadata = {
  title: "watcher-pisos",
  description: "Panel self-hosted para monitorizar anuncios inmobiliarios.",
};

startWebScheduler();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
