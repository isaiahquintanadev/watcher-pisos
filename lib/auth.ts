import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accessIdentity } from "@/lib/access";
import { prisma } from "@/lib/prisma";

export const currentUser = cache(async () => {
  const request = await headers();
  const localEmail = process.env.NODE_ENV === "development" && process.env.WATCHER_DEV_USER;
  if (localEmail) {
    return prisma.appUser.findFirst({ where: { email: localEmail.toLowerCase(), isActive: true } });
  }
  const identity = await accessIdentity(request.get("cf-access-jwt-assertion"));
  if (!identity) return null;

  const user = await prisma.appUser.findUnique({ where: { email: identity.email } });
  if (!user?.isActive || (user.accessSubject && user.accessSubject !== identity.subject)) return null;
  if (user.accessSubject) return user;
  const bound = await prisma.appUser.updateMany({
    where: { id: user.id, accessSubject: null, isActive: true },
    data: { accessSubject: identity.subject },
  }).catch((error: unknown) => {
    if (typeof error === "object" && error && "code" in error && error.code === "P2002") return { count: 0 };
    throw error;
  });
  return bound.count ? user : prisma.appUser.findFirst({
    where: { id: user.id, accessSubject: identity.subject, isActive: true },
  });
});

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/acceso");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/");
  return user;
}

export function sameOrigin(request: Request) {
  const expected = process.env.APP_URL || (process.env.NODE_ENV === "development" ? request.url : "");
  return Boolean(expected && request.headers.get("origin") === new URL(expected).origin);
}
