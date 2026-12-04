"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function removeDevice(id: string) {
  const user = await requireUser();
  await prisma.pushSubscription.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/ajustes");
}
