import { Bookmark, Clock3, House, Radar, Settings2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { UserRole } from "@/generated/prisma/client";

const sections = [
  { href: "/", name: "Novedades", icon: Radar },
  { href: "/guardados", name: "Guardados", icon: Bookmark },
  { href: "/historial", name: "Historial", icon: Clock3 },
  { href: "/no-disponibles", name: "No disponibles", icon: House },
];

export function Brand() {
  return <Link href="/" className="brand" translate="no">
    <span className="brand-icon"><Radar size={24} aria-hidden /></span>
    <span>Watcher<span className="brand-secondary"> Pisos</span></span>
  </Link>;
}

export function Shell({ role, path, children }: { role: UserRole; path: string; children: ReactNode }) {
  return <>
    <a className="skip" href="#contenido">Saltar al contenido</a>
    <div className="app-shell">
      <aside className="side">
        <header className="shell-header">
          <Brand />
          <div className="shell-tools">
            {role === "ADMIN" && <Link href="/administracion" aria-label="Administración" title="Administración" aria-current={path === "/administracion" ? "page" : undefined}>
              <ShieldCheck size={20} aria-hidden />
            </Link>}
            <Link href="/ajustes" aria-label="Ajustes" title="Ajustes" aria-current={path === "/ajustes" ? "page" : undefined}>
              <Settings2 size={20} aria-hidden />
            </Link>
          </div>
        </header>
        <nav className="nav" aria-label="Secciones">
          {sections.map(({ href, name, icon: Icon }) => <Link href={href} key={href} aria-current={path === href ? "page" : undefined}>
            <Icon size={20} aria-hidden /><span>{name}</span>
          </Link>)}
        </nav>
      </aside>
      <main id="contenido" tabIndex={-1} className="main">{children}</main>
    </div>
  </>;
}
