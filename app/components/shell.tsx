import { Bookmark, Clock3, Radar, Settings2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { UserRole } from "@/generated/prisma/client";

const sections = [
  { href: "/", name: "Novedades", icon: Radar },
  { href: "/guardados", name: "Guardados", icon: Bookmark },
  { href: "/historial", name: "Historial", icon: Clock3 },
  { href: "/ajustes", name: "Ajustes", icon: Settings2 },
];

export function Brand() {
  return <Link href="/" className="brand" translate="no">
    <span className="brand-icon"><Radar size={24} aria-hidden /></span>
    <span>Watcher<span className="brand-secondary"> Pisos</span></span>
  </Link>;
}

export function Shell({ role, path, children }: { role: UserRole; path: string; children: ReactNode }) {
  const nav = role === "ADMIN" ? [...sections, { href: "/administracion", name: "Administración", icon: ShieldCheck }] : sections;
  return <>
    <a className="skip" href="#contenido">Saltar al contenido</a>
    <div className="app-shell">
      <aside className="side">
        <Brand />
        <nav className="nav" aria-label="Secciones">
          {nav.map(({ href, name, icon: Icon }) => <Link href={href} key={href} aria-current={path === href ? "page" : undefined}>
            <Icon size={20} aria-hidden /><span>{href === "/administracion" ? <><span className="nav-long">Administración</span><span className="nav-short">Admin</span></> : name}</span>
          </Link>)}
        </nav>
      </aside>
      <main id="contenido" tabIndex={-1} className="main">{children}</main>
    </div>
  </>;
}
