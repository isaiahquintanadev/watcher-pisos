import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { readOps, type BackupStatus, type HostMetrics } from "@/lib/ops-status";
import { createTransporter } from "@/lib/notifications";

const day = 86_400_000;

export async function maintainData(now = new Date()) {
  const cutoff = (days: number) => new Date(+now - days * day);
  await prisma.$transaction([
    prisma.$executeRaw`
      WITH eligible AS MATERIALIZED (
        SELECT listing.id FROM "Listing" listing
        JOIN "WatchSource" source ON source.key = listing.source
        WHERE listing.status = 'UNAVAILABLE' AND listing."unavailableSince" <= ${cutoff(90)}
          AND listing."absenceCheckedAt" >= listing."unavailableSince" + INTERVAL '90 days'
          AND listing."absenceCheckedAt" = source."lastSuccessAt"
          AND source."isActive" AND source."lastResult" IN ('NEW_LISTINGS', 'NO_NEWS')
          AND NOT EXISTS (
            SELECT 1 FROM "ScanRun" run WHERE run.source = source.key AND run."finishedAt" IS NULL
          )
        FOR UPDATE OF listing SKIP LOCKED
      ), expired_events AS (
        SELECT event.id FROM "ListingEvent" event JOIN eligible ON event."listingId" = eligible.id
      ), detach_events AS (
        UPDATE "NotificationJob" job
        SET "eventIds" = ARRAY(SELECT unnest(job."eventIds") EXCEPT SELECT id FROM expired_events)
        WHERE job."eventIds" && ARRAY(SELECT id FROM expired_events)
      )
      DELETE FROM "Listing" listing USING eligible WHERE listing.id = eligible.id
    `,
    prisma.scanRun.deleteMany({ where: { finishedAt: { lt: cutoff(15) }, errorMessage: null } }),
    prisma.scanRun.updateMany({
      where: { finishedAt: { lt: cutoff(15), gte: cutoff(30) }, errorMessage: { not: null }, sourceStats: { not: Prisma.DbNull } },
      data: { sourceStats: Prisma.DbNull, foundCount: 0, createdCount: 0, updatedCount: 0, unavailableCount: 0 },
    }),
    prisma.scanRun.deleteMany({ where: { finishedAt: { lt: cutoff(30) } } }),
    prisma.notificationJob.deleteMany({ where: { finishedAt: { lt: cutoff(15) }, status: { in: ["SENT", "EXPIRED"] } } }),
    prisma.notificationJob.updateMany({ where: { status: "FAILED", finishedAt: { lt: cutoff(15), gte: cutoff(30) }, eventIds: { isEmpty: false } }, data: { eventIds: [] } }),
    prisma.notificationJob.deleteMany({ where: { finishedAt: { lt: cutoff(30) } } }),
    prisma.crawlDetail.deleteMany({ where: { checkedAt: { lt: cutoff(2) } } }),
  ]);
}

export async function administrativeAlerts() {
  const now = Date.now();
  const [host, backup, sources, failed, config, previous] = await Promise.all([
    readOps<HostMetrics>("host"),
    readOps<BackupStatus & { failures?: number }>("backup"),
    prisma.watchSource.findMany({ where: {
      isActive: true, consecutiveErrors: { gte: 3 },
      OR: [{ lastSuccessAt: { lt: new Date(now - day) } }, { lastSuccessAt: null, createdAt: { lt: new Date(now - day) } }],
    }, select: { name: true, key: true }, orderBy: { key: "asc" } }),
    prisma.notificationJob.count({ where: { status: "FAILED", finishedAt: { gte: new Date(now - day) } } }),
    prisma.operationStatus.findUnique({ where: { key: "settings" } }),
    prisma.operationStatus.findUnique({ where: { key: "admin-alert" } }),
  ]);
  const issues: string[] = [];
  if (host && (host.diskPercent >= 90 || host.diskFreeBytes < 2 * 1024 ** 3)) issues.push("Espacio crítico: se han pausado las comprobaciones.");
  else if (host && (host.diskPercent >= 80 || host.diskFreeBytes < 5 * 1024 ** 3)) issues.push("El espacio libre del miniPC está por debajo del umbral de aviso.");
  if (host?.worker === "unhealthy" || host?.worker === "exited") issues.push("El proceso de rastreo no responde.");
  if (backup?.reason === "backup_over_limit") issues.push("Una copia de PostgreSQL supera el límite de 1 GB.");
  else if (backup && ((backup.failures ?? 0) >= 2 || now - +new Date(backup.at) > 2 * day)) issues.push("Fallo reiterado o ausencia de una copia diaria reciente.");
  if (sources.length) issues.push(`Agencias sin comprobación completa reciente: ${sources.map((source) => source.name).join(", ")}.`);
  if (failed >= 3) issues.push("Se han producido fallos persistentes al enviar notificaciones.");
  const last = previous?.value as { consistent?: string; attemptedAt?: number; sentAt?: number } | null;
  const fingerprint = issues.join("\n");
  if ((!fingerprint && !last?.consistent) || now - (last?.attemptedAt ?? 0) < 3_600_000 ||
    (fingerprint === last?.consistent && now - (last?.sentAt ?? 0) < day)) return;
  const settings = config?.value as { alertEmail?: string } | null;
  const to = settings?.alertEmail ?? process.env.WATCHER_ADMIN_EMAIL;
  const smtp = createTransporter();
  if (!to || !smtp) return;
  const record = (value: { consistent?: string; attemptedAt: number; sentAt?: number }) =>
    prisma.operationStatus.upsert({ where: { key: "admin-alert" }, create: { key: "admin-alert", value }, update: { value } });
  await record({ ...last, attemptedAt: now });
  try {
    await smtp.sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER, to,
      subject: fingerprint ? "Watcher Pisos · Incidencia de mantenimiento" : "Watcher Pisos · Incidencia resuelta",
      text: `${fingerprint || "Las incidencias que se habían comunicado ya no están activas."}\n\n${process.env.APP_URL ?? "https://pisos.isaiahhub.com"}/administracion`,
      disableFileAccess: true, disableUrlAccess: true,
    });
    await record({ consistent: fingerprint, attemptedAt: now, sentAt: now });
  } catch {
    console.error("No se pudo enviar la alerta administrativa");
  }
}
