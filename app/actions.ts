"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { eventLabels, propertyTypes } from "@/lib/preferences";

type Operation = "seen" | "saved" | "dismissed";
type Delta = { id: string; before: string | null; after: string | null };
const fields = { seen: "seenAt", saved: "savedAt", dismissed: "dismissedAt" } as const;

export async function setPersonal(ids: string[], operation: Operation, value: boolean) {
  const user = await requireUser();
  if (!Object.hasOwn(fields, operation) || !Array.isArray(ids) || !ids.length || ids.length > 50 ||
    ids.some((id) => typeof id !== "string" || id.length > 80) || typeof value !== "boolean") {
    throw new Error("Acción inválida");
  }
  const field = fields[operation];
  return prisma.$transaction(async (db) => {
    const rows = await db.listing.findMany({
      where: { id: { in: ids }, status: "ACTIVE" }, select: { id: true, personal: { where: { userId: user.id }, select: { seenAt: true, dismissedAt: true, savedAt: true } } },
    });
    const delta: Delta[] = [];
    for (const row of rows) {
      const current = row.personal[0]?.[field] ?? null;
      if (Boolean(current) === value) continue;
      const next = value ? new Date() : null;
      const key = { userId: user.id, listingId: row.id };
      await db.listingPersonal.upsert({ where: { userId_listingId: key }, create: { ...key, [field]: next }, update: { [field]: next } });
      delta.push({ id: row.id, before: current?.toISOString() ?? null, after: next?.toISOString() ?? null });
    }
    return delta;
  });
}

export async function undoPersonal(operation: Operation, entries: Delta[]) {
  const user = await requireUser();
  if (!Object.hasOwn(fields, operation) || !Array.isArray(entries) || entries.length > 50) throw new Error("Acción inválida");
  const field = fields[operation];
  return prisma.$transaction(entries.map((entry) => {
    const before = entry.before === null ? null : new Date(entry.before);
    const after = entry.after === null ? null : new Date(entry.after);
    if (typeof entry.id !== "string" || entry.id.length > 80 || (before && isNaN(+before)) || (after && isNaN(+after))) {
      throw new Error("Acción inválida");
    }
    return prisma.listingPersonal.updateMany({
      where: { userId: user.id, listingId: entry.id, listing: { status: "ACTIVE" }, [field]: after },
      data: { [field]: before },
    });
  })).then((rows) => rows.reduce((total, row) => total + row.count, 0));
}

export async function saveNotes(id: string, data: FormData) {
  const user = await requireUser();
  const notes = String(data.get("notes") ?? "").trim().slice(0, 4000) || null;
  const key = { userId: user.id, listingId: id };
  await prisma.listingPersonal.upsert({ where: { userId_listingId: key }, create: { ...key, notes }, update: { notes } });
  revalidatePath(`/anuncios/${id}`);
}

export async function savePreferences(data: FormData) {
  const user = await requireUser();
  const [zones, sources] = await Promise.all([
    prisma.zone.findMany({ where: { isActive: true }, select: { slug: true } }),
    prisma.watchSource.findMany({ select: { key: true } }),
  ]);
  const optionalPrice = (key: string) => {
    const raw = String(data.get(key) ?? "").trim();
    if (!raw) return null;
    if (!/^\d{1,9}$/.test(raw)) throw new Error("El precio debe ser un número entero entre 0 y 999.999.999");
    return Number(raw);
  };
  const minPrice = optionalPrice("minPrice");
  const maxPrice = optionalPrice("maxPrice");
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) throw new Error("El mínimo supera el máximo");
  await prisma.appUser.update({
    where: { id: user.id },
    data: {
      zoneSlugs: zones.map((zone) => zone.slug).filter((slug) => data.getAll("zones").includes(slug)),
      sourceKeys: sources.map((source) => source.key).filter((key) => data.getAll("sources").includes(key)),
      propertyTypes: propertyTypes.map(([id]) => id).filter((id) => data.getAll("types").includes(id)),
      minPrice, maxPrice, emailEnabled: data.has("email"), emailTypes: [],
      notifyKinds: (Object.keys(eventLabels) as (keyof typeof eventLabels)[]).filter((kind) => data.getAll("events").includes(kind)),
    },
  });
  revalidatePath("/", "layout");
}
