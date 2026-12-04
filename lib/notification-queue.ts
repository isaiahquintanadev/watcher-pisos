import type { NotificationJob, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { createTransporter } from "@/lib/notifications";
import { eventLabels, preferenceConditions } from "@/lib/preferences";
import { money } from "@/lib/format";
import { pushConfig, validPushEndpoint } from "@/lib/push-config";
import { sendNotification } from "web-push";

const expiresIn = 36 * 3_600_000;
const maxAttempts = 6;

export async function enqueueAgencyEvents(db: Prisma.TransactionClient, scanId: string, eventIds: string[]) {
  if (eventIds.length === 0) return;
  const users = await db.appUser.findMany({
    where: { isActive: true, OR: [{ emailEnabled: true }, { subscriptions: { some: {} } }] },
    include: { subscriptions: { select: { id: true } } },
  });
  const jobs: Prisma.NotificationJobCreateManyInput[] = [];
  const expiresAt = new Date(Date.now() + expiresIn);
  for (const user of users) {
    const events = await db.listingEvent.findMany({
      where: { id: { in: eventIds }, kind: { in: user.notifyKinds }, listing: { AND: preferenceConditions(user) } },
      select: { id: true, kind: true, listing: { select: { propertyType: true } } },
    });
    const addJobs = (channel: "EMAIL" | "PUSH", ids: string[], subscriptionId?: string) => {
      const groupSize = channel === "PUSH" ? 6 : 16;
      for (let index = 0; index < ids.length; index += groupSize) {
        jobs.push({
          dedupeKey: [scanId, user.id, subscriptionId ?? channel, index].join(":"),
          userId: user.id, channel, subscriptionId, expiresAt, eventIds: ids.slice(index, index + groupSize),
        });
      }
    };
    if (user.emailEnabled) {
      addJobs("EMAIL", events.filter((event) => emailEventAllowed(user.emailTypes, event)).map((event) => event.id));
    }
    for (const subscription of user.subscriptions) addJobs("PUSH", events.map((event) => event.id), subscription.id);
  }
  if (jobs.length > 0) await db.notificationJob.createMany({ data: jobs, skipDuplicates: true });
}

function emailEventAllowed(types: string[], event: { kind: string; listing: { propertyType: string | null } }) {
  return event.kind !== "DETECTED" || !types.length || types.includes(event.listing.propertyType ?? "");
}

export async function claimNotification() {
  const jobs = await prisma.$queryRaw<NotificationJob[]>`
    WITH candidate AS (
      SELECT id FROM "NotificationJob"
      WHERE "expiresAt" > now() AND attempts < ${maxAttempts} AND (
        (status = 'PENDING' AND "nextAttemptAt" <= now()) OR
        (status = 'SENDING' AND "leaseUntil" <= now())
      )
      ORDER BY "nextAttemptAt", id FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE "NotificationJob" AS job
    SET status = 'SENDING', attempts = job.attempts + 1, "leaseUntil" = now() + interval '90 seconds'
    FROM candidate WHERE job.id = candidate.id RETURNING job.*
  `;
  return jobs[0];
}

export async function expireNotifications() {
  const now = new Date();
  const eligible = { OR: [{ status: "PENDING" as const }, { status: "SENDING" as const, leaseUntil: { lte: now } }] };
  await prisma.notificationJob.updateMany({
    where: { AND: [eligible, { expiresAt: { lte: now } }] },
    data: { status: "EXPIRED", finishedAt: now, leaseUntil: null },
  });
  await prisma.notificationJob.updateMany({
    where: { AND: [eligible, { attempts: { gte: maxAttempts } }] },
    data: { status: "FAILED", finishedAt: now, leaseUntil: null, lastError: "Se agotaron los intentos de entrega" },
  });
}

async function deliver(job: NotificationJob) {
  const user = await prisma.appUser.findUnique({ where: { id: job.userId } });
  if (!user?.isActive || (job.channel === "EMAIL" && !user.emailEnabled)) return false;
  const events = await prisma.listingEvent.findMany({
    where: { id: { in: job.eventIds }, kind: { in: user.notifyKinds }, listing: { AND: preferenceConditions(user) } },
    include: { listing: true },
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
  });
  const current = events.filter((event) =>
    (event.kind !== "DETECTED" || event.listing.status === "ACTIVE") &&
    (job.channel !== "EMAIL" || emailEventAllowed(user.emailTypes, event)));
  if (!current.length) return false;
  const app = new URL(process.env.APP_URL || "https://pisos.isaiahhub.com");
  const sources = await prisma.watchSource.findMany({
    where: { key: { in: current.map((event) => event.listing.source) } }, select: { key: true, name: true },
  });
  const names = new Map(sources.map((source) => [source.key, source.name]));
  const lines = current.map(({ listing, kind, newPrice }) => ({
    label: eventLabels[kind],
    body: [listing.zoneName, money(newPrice ?? listing.price), names.get(listing.source) ?? listing.source,
      listing.area !== null && `${listing.area} m²`, listing.rooms !== null && `${listing.rooms} hab.`].filter(Boolean).join(" · "),
    url: `/anuncios/${listing.id}`,
  }));
  const main = lines[0];
  const title = lines.length === 1 ? main.label : `${lines.length} novedades inmobiliarias`;

  if (job.channel === "EMAIL") {
    const smtp = createTransporter();
    if (!smtp) throw new Error("SMTP_CONFIG");
    await smtp.sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
      to: user.emailDestination ?? user.email,
      subject: `Watcher Pisos · ${title}`,
      messageId: `<watcher-${job.id}@${app.hostname}>`,
      text: lines.map((line) => [line.label, line.body, new URL(line.url, app).href].join("\n")).join("\n\n"),
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    return true;
  }

  const subscription = job.subscriptionId
    ? await prisma.pushSubscription.findFirst({ where: { id: job.subscriptionId, userId: user.id } }) : null;
  if (!subscription || !validPushEndpoint(subscription.endpoint)) return false;
  const vapid = pushConfig();
  if (!vapid) throw new Error("PUSH_CONFIG");
  try {
    await sendNotification({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    }, JSON.stringify({
      title, body: lines.length > 1 ? `${main.body} · +${lines.length - 1} más` : main.body,
      url: main.url, tag: job.id,
    }), { vapidDetails: vapid, timeout: 12_000, TTL: 21600, urgency: "normal" });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await prisma.pushSubscription.deleteMany({ where: { id: subscription.id, userId: user.id } });
      return false;
    }
    throw error;
  }
  return true;
}

export async function processNotification(job: NotificationJob) {
  const where = { id: job.id, status: "SENDING" as const, leaseUntil: job.leaseUntil };
  try {
    const sent = await deliver(job);
    await prisma.notificationJob.updateMany({
      where, data: { status: sent ? "SENT" : "EXPIRED", finishedAt: new Date(), leaseUntil: null, lastError: null },
    });
  } catch (error) {
    const status = (error as { statusCode?: number; responseCode?: number }).statusCode ??
      (error as { responseCode?: number }).responseCode;
    const final = job.attempts >= maxAttempts;
    // Los errores de transporte pueden incluir URLs o direcciones privadas.
    const reason = typeof status === "number" ? `Respuesta del proveedor ${status}` : "Configuración o conexión del canal";
    await prisma.notificationJob.updateMany({ where, data: {
      status: final ? "FAILED" : "PENDING", lastError: reason, leaseUntil: null,
      nextAttemptAt: new Date(Date.now() + Math.min(3600, 60 * 3 ** (job.attempts - 1)) * 1000),
      finishedAt: final ? new Date() : null,
    } });
  }
}
