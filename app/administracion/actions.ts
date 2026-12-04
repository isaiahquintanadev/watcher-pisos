"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { validEmail } from "@/lib/access";
import { normalize } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

function integer(data: FormData, key: string, min: number, max: number) {
  const value = Number(data.get(key));
  if (!Number.isInteger(value) || value < min || value > max) throw new Error("Valor fuera del rango permitido");
  return value;
}

export async function saveAgency(key: string, form: FormData) {
  await requireAdmin();
  if (form.get("operation") === "scan") {
    const source = await prisma.watchSource.findUniqueOrThrow({ where: { key } });
    if (!source.isActive) throw new Error("Activa esta agencia antes de pedir una comprobación");
    const last = await prisma.scanRun.findFirst({ where: { source: key }, orderBy: { startedAt: "desc" } });
    const requested = new Date();
    const next = new Date(Math.max(+requested, +(last?.startedAt ?? 0) + 2 * 60_000));
    await prisma.watchSource.update({
      where: { key }, data: { manualRequestedAt: requested, nextScanAt: source.consecutiveErrors ? undefined : next },
    });
  } else {
    await prisma.watchSource.update({
      where: { key }, data: { isActive: form.has("enabled"), scanIntervalMinutes: integer(form, "interval", 10, 1440),
        crawlDelaySeconds: integer(form, "delay", 2, 3600) },
    });
  }
  revalidatePath("/administracion");
}

export async function saveUser(form: FormData) {
  const admin = await requireAdmin();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const role = form.get("role");
  const isActive = form.has("active");
  if (!validEmail.test(email) || email.length > 254 || (role !== "ADMIN" && role !== "USER") ||
    (email === admin.email && (!isActive || role !== "ADMIN"))) throw new Error("Cuenta inválida");
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(621701, 4)`;
    const actor = await db.appUser.findFirst({ where: { id: admin.id, isActive: true, role: "ADMIN" } });
    if (!actor) throw new Error("Se requieren permisos de administración");
    await db.appUser.upsert({ where: { email }, create: { email, role, isActive }, update: { role, isActive } });
  });
  revalidatePath("/administracion");
}

export async function saveZone(form: FormData) {
  await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const slug = String(form.get("slug") ?? "").trim() ||
    normalize(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const keywords = String(form.get("keywords") ?? "").split(",").map((part) => part.trim()).filter(Boolean).slice(0, 20);
  const postalCodes = String(form.get("postalCodes") ?? "").split(",").map((part) => part.trim()).filter((v) => /^\d{5}$/.test(v));
  const isActive = form.has("active");
  if (!name || name.length > 80 || !/^[a-z0-9-]{1,80}$/.test(slug)) throw new Error("Nombre de zona inválido");
  const data = { name, isActive, keywords: keywords.length ? keywords : [name], postalCodes };
  await prisma.$transaction([
    prisma.watchZone.upsert({ where: { slug }, create: { slug, ...data }, update: data }),
    prisma.zone.upsert({ where: { slug }, create: { slug, name, isActive }, update: { name, isActive } }),
    prisma.crawlDetail.deleteMany(),
  ]);
  revalidatePath("/", "layout");
}

export async function saveOps(form: FormData) {
  await requireAdmin();
  const email = String(form.get("alertEmail") ?? "").trim().toLowerCase();
  if (email && (!validEmail.test(email) || email.length > 254)) throw new Error("Email inválido");
  const value = { alertEmail: email, concurrency: integer(form, "concurrency", 1, 3) };
  await prisma.operationStatus.upsert({ where: { key: "settings" }, create: { key: "settings", value }, update: { value } });
  revalidatePath("/administracion");
}
