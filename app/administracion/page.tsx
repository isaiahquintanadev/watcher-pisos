import { Activity, Bell, HardDrive, Users, Workflow } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { madridDate, number } from "@/lib/format";
import { readOps, type BackupStatus, type HostMetrics } from "@/lib/ops-status";
import type { ScanResult } from "@/generated/prisma/enums";
import { Shell } from "@/app/components/shell";
import { FeedbackForm } from "@/app/components/feedback-form";
import { saveAgency, saveOps, saveUser, saveZone } from "./actions";

const resultText: Record<ScanResult, string> = {
  NO_NEWS: "Comprobada sin novedades", NEW_LISTINGS: "Comprobada con novedades",
  PARTIAL: "Cobertura parcial", UNREACHABLE: "Inaccesible temporalmente", PERSISTENT_ERROR: "Error persistente",
};
const date = (value: string | Date | null | undefined) => value ? madridDate.format(new Date(value)) : "Pendiente";
const size = (value: number | undefined, unit = 1024 ** 2) => value === undefined ? "Pendiente" : number.format(Math.round(value / unit * 10) / 10);

export default async function Page() {
  const admin = await requireAdmin();
  const [sources, runs, userList, zones, groups, failed, host, backup, restore, settings, catalogSize] = await Promise.all([
    prisma.watchSource.findMany({ orderBy: { name: "asc" } }),
    prisma.scanRun.findMany({ orderBy: { startedAt: "desc" }, distinct: ["source"], take: 50 }),
    prisma.appUser.findMany({ orderBy: { email: "asc" } }),
    prisma.watchZone.findMany({ orderBy: { name: "asc" } }),
    prisma.notificationJob.groupBy({ by: ["status"], _count: true }),
    prisma.notificationJob.findMany({ where: { status: "FAILED" }, orderBy: { finishedAt: "desc" }, take: 8,
      select: { finishedAt: true, channel: true, attempts: true, lastError: true } }),
    readOps<HostMetrics>("host"), readOps<BackupStatus>("backup"), readOps<{ at: string; status: string }>("restore"),
    prisma.operationStatus.findUnique({ where: { key: "settings" } }),
    prisma.$queryRaw<{ bytes: number; count: number }[]>`SELECT pg_database_size(current_database())::float8 AS bytes, (SELECT count(*)::int FROM "Listing") AS count`,
  ]);
  const config = settings?.value as { alertEmail?: string; concurrency?: number } | null;
  const counts = Object.fromEntries(groups.map((group) => [group.status, group._count]));
  const running = runs.filter((run) => !run.finishedAt).length;
  return <Shell role="ADMIN" path="/administracion">
    <header className="page-heading"><h1>Administración</h1><p>Agencias, accesos y estado del servicio.</p></header>
    <div className="admin-grid">
      <section className="surface section-pad stack">
        <h2><Activity size={20} aria-hidden /> Estado general</h2>
        <dl className="facts">
          <div><dt>Versión</dt><dd>{process.env.WATCHER_VERSION ?? "Desarrollo"}</dd></div>
          <div><dt>Rastreador</dt><dd>{host?.worker ?? "Sin telemetría"} · {running} en curso</dd></div>
          <div><dt>Web / PostgreSQL</dt><dd>{host?.web ?? "Sin telemetría"} / {host?.db ?? "Conectado"}</dd></div>
          <div><dt>CPU del equipo</dt><dd>{host ? `${host.cpuPercent} %` : "Pendiente"}</dd></div>
          <div><dt>RAM del equipo</dt><dd>{host ? `${host.memoryUsedMiB} de ${host.memoryTotalMiB} MiB` : "Pendiente"}</dd></div>
          <div><dt>Disco</dt><dd>{host ? `${host.diskPercent} % · ${size(host.diskFreeBytes, 1024 ** 3)} GiB libres` : "Pendiente"}</dd></div>
          <div><dt>Catálogo</dt><dd>{number.format(catalogSize[0].count)} anuncios · BD {size(catalogSize[0].bytes)} MiB</dd></div>
          <div><dt>Telemetría</dt><dd>{date(host?.at)}</dd></div>
        </dl>
      </section>
      <section className="surface section-pad stack">
        <h2><HardDrive size={20} aria-hidden /> Copias de seguridad</h2>
        <dl className="facts">
          <div><dt>Última ejecución</dt><dd>{date(backup?.at)}</dd></div>
          <div><dt>Resultado</dt><dd>{backup?.status === "ok" ? `Validada · ${size(backup.bytes)} MiB` : ({ backup_over_limit: "Supera 1 GB", disk_space: "Espacio insuficiente", validation_failed: "Validación fallida", backup_failed: "No se pudo completar" }[backup?.reason ?? ""] ?? "Pendiente")}</dd></div>
          <div><dt>Última restauración de prueba</dt><dd>{date(restore?.at)}</dd></div>
          <div><dt>Retención</dt><dd>Diaria · 3 copias · 1 GB</dd></div>
        </dl>
      </section>
      <section className="surface section-pad stack">
        <h2><Bell size={20} aria-hidden /> Notificaciones</h2>
        <p>{counts.PENDING ?? 0} pendientes · {counts.SENDING ?? 0} en envío · {counts.FAILED ?? 0} fallidas</p>
        <p className="muted">Procesador {host?.notifier ?? "sin telemetría"}</p>
        {failed.length > 0 && <ul className="timeline">{failed.map((job, index) => <li key={index}>{job.channel} · {job.attempts} intentos · {date(job.finishedAt)}<span>{job.lastError}</span></li>)}</ul>}
      </section>
      <section className="surface section-pad stack">
        <h2><Workflow size={20} aria-hidden /> Configuración global</h2>
        <FeedbackForm action={saveOps} label="Guardar configuración">
          <label>Agencias simultáneas<input name="concurrency" type="number" min={1} max={3} defaultValue={config?.concurrency ?? Number(process.env.CRAWL_CONCURRENCY ?? 2)} required /></label>
          <label>Correo de alertas administrativas<input name="alertEmail" type="email" autoComplete="email" defaultValue={config?.alertEmail ?? process.env.WATCHER_ADMIN_EMAIL ?? ""} /></label>
        </FeedbackForm>
      </section>
    </div>
    <section className="surface section-pad stack admin-section">
      <h2><Workflow size={20} aria-hidden /> Agencias</h2>
      {sources.map((source) => {
        const run = runs.find((item) => item.source === source.key);
        const runNow = saveAgency.bind(null, source.key);
        return <details className="admin-entry" key={source.id}>
          <summary><strong>{source.name}</strong><span>{!source.isActive ? "Desactivada" : run && !run.finishedAt ? "En curso" : source.lastResult ? resultText[source.lastResult] : "Pendiente"} · {source.scanIntervalMinutes} min</span></summary>
          <dl className="facts">
            <div><dt>Última comprobación</dt><dd>{date(run?.finishedAt ?? run?.startedAt)}</dd></div>
            <div><dt>Última correcta</dt><dd>{date(source.lastSuccessAt)}</dd></div>
            <div><dt>Próxima comprobación</dt><dd>{source.isActive ? date(source.nextScanAt) : "Desactivada"}{source.manualRequestedAt && " · Solicitada"}</dd></div>
            <div><dt>Duración y novedades</dt><dd>{run?.finishedAt ? Math.round((+run.finishedAt - +run.startedAt) / 1000) + " s" : "Pendiente"} · {run?.createdCount ?? 0} nuevos</dd></div>
          </dl>
          {run?.errorMessage && <p className="callout">{run.errorMessage}</p>}
          <FeedbackForm action={runNow} label="Guardar agencia">
            <div className="field-pair">
              <label>Intervalo (min)<input type="number" name="interval" min={10} max={1440} required defaultValue={source.scanIntervalMinutes} /></label>
              <label>Pausa entre peticiones (s)<input type="number" name="delay" min={2} max={3600} required defaultValue={source.crawlDelaySeconds} /></label>
            </div>
            <label className="choice"><input name="enabled" type="checkbox" defaultChecked={source.isActive} /> Agencia activa</label>
          </FeedbackForm>
          {source.isActive && <FeedbackForm action={runNow} label="Solicitar comprobación"><input name="operation" value="scan" type="hidden" /></FeedbackForm>}
        </details>;
      })}
    </section>
    <section className="surface section-pad stack admin-section">
      <h2>Zonas globales</h2>
      {[...zones, null].map((zone) => <details className="admin-entry" key={zone?.slug ?? "new"}>
        <summary>{zone?.name ?? "Añadir zona"}</summary>
        <FeedbackForm action={saveZone} label="Guardar zona">
          {zone && <input type="hidden" name="slug" value={zone.slug} />}
          <div className="field-pair">
            <label>Nombre<input name="name" required maxLength={80} defaultValue={zone?.name} /></label>
            <label>Palabras clave separadas por coma<input name="keywords" maxLength={500} defaultValue={zone?.keywords.join(", ")} /></label>
            <label>Códigos postales separados por coma<input name="postalCodes" maxLength={250} defaultValue={zone?.postalCodes.join(", ")} /></label>
          </div>
          <label className="choice"><input type="checkbox" name="active" defaultChecked={zone?.isActive ?? true} /> Zona activa</label>
        </FeedbackForm>
      </details>)}
    </section>
    <section className="surface section-pad stack admin-section">
      <h2><Users size={20} aria-hidden /> Usuarios y roles</h2>
      {[...userList, null].map((user) => <details className="admin-entry" key={user?.id ?? "new"}>
        <summary>{user?.email ?? "Añadir usuario"}{user && <span>{user.role === "ADMIN" ? "Administrador" : "Usuario"} · {user.isActive ? "Activo" : "Desactivado"}</span>}</summary>
        {user?.id === admin.id ? <p>Esta es tu cuenta de administración.</p> : <FeedbackForm action={saveUser} label="Guardar usuario">
          <div className="field-pair">
            <label>Correo de Cloudflare Access<input type="email" name="email" required autoComplete="email" spellCheck={false} defaultValue={user?.email} readOnly={Boolean(user)} /></label>
            <label>Rol<select name="role" defaultValue={user?.role ?? "USER"}><option value="USER">Usuario</option><option value="ADMIN">Administrador</option></select></label>
          </div>
          <label className="choice"><input name="active" type="checkbox" defaultChecked={user?.isActive ?? true} /> Cuenta activa</label>
        </FeedbackForm>}
      </details>)}
    </section>
  </Shell>;
}
