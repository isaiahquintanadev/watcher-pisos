import { prisma } from "@/lib/prisma";
import { scanLocalRealEstateSources } from "@/worker/sources/local-real-estate";

export async function runScan() {
  const run = await prisma.scanRun.create({
    data: {
      source: "local-real-estate",
    },
  });

  try {
    console.log("Consultando inmobiliarias locales.");
    const result = await scanLocalRealEstateSources();

    await prisma.scanRun.update({
      where: { id: run.id },
      data: {
        ok: true,
        finishedAt: new Date(),
        foundCount: result.foundCount,
        createdCount: result.createdCount,
        updatedCount: result.updatedCount,
      },
    });

    console.log(
      `Scan de inmobiliarias locales completado. Encontrados: ${result.foundCount}. Creados: ${result.createdCount}. Actualizados: ${result.updatedCount}. Omitidos: ${result.skippedCount}. Errores: ${result.errorCount}.`,
    );

    return result;
  } catch (error) {
    await prisma.scanRun.update({
      where: { id: run.id },
      data: {
        ok: false,
        finishedAt: new Date(),
        errorMessage: error instanceof Error ? error.message : String(error),
      },
    });

    throw error;
  }
}
