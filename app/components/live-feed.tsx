"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine } from "lucide-react";

type Stats = { pending: number; today: number; incoming: number; monitored: boolean };
export function LiveFeed({ initial, snapshot }: { initial: Stats; snapshot: string }) {
  const router = useRouter();
  const [live, setLive] = useState<{ snapshot: string; stats: Stats }>();
  const [expired, setExpired] = useState(false);
  const [loading, startTransition] = useTransition();
  const stats = live?.snapshot === snapshot ? live.stats : initial;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function check() {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/novedades?desde=${encodeURIComponent(snapshot)}`, { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.redirected) {
          if (active) setExpired(true);
          return;
        }
        if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
          const stats = await response.json() as Stats;
          if (active) {
            setLive({ snapshot, stats });
            setExpired(false);
          }
        }
      } catch {
        // La siguiente comprobación reintenta tras una pérdida breve de conexión.
      }
    }
    const timer = window.setInterval(check, 45_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [snapshot]);

  return <>
    <div className="overview">
      <div className="metric"><strong>{stats.today}</strong><span>Detectados hoy</span></div>
      <div className="metric"><strong>{stats.pending}</strong><span>Pendientes de revisar</span></div>
      <p className="monitor"><span className={stats.monitored ? "status-dot good" : "status-dot"} />{stats.monitored ? "Todas las agencias comprobadas" : "Algunas agencias están pendientes de comprobar"}</p>
    </div>
    <div aria-live="polite">
      {expired && <p className="callout">Tu sesión necesita renovarse. <button className="button" onClick={() => window.location.reload()}>Volver a entrar</button></p>}
      {!expired && stats.incoming > 0 && <button className="button accent update-feed" disabled={loading} onClick={() => startTransition(() => router.refresh())}>
        <ArrowDownToLine size={17} aria-hidden /> {loading ? "Actualizando…" : stats.incoming === 1 ? "Incorporar 1 anuncio nuevo" : `Incorporar ${stats.incoming} anuncios nuevos`}
      </button>}
    </div>
  </>;
}
