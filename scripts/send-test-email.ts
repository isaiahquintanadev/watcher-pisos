import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { sendTestEmail } from "@/lib/notifications";

async function main() {
  const explicitEmail = process.argv[2]?.trim();
  const settings = await prisma.searchSettings.findUnique({
    where: { id: "default" },
    select: { notificationEmail: true },
  });
  const destination = explicitEmail || settings?.notificationEmail?.trim();

  if (!destination) {
    throw new Error(
      "No hay email destino. Configuralo en /configuracion o pasalo como argumento.",
    );
  }

  await sendTestEmail(destination);
  console.log(`Email de prueba enviado a ${destination}.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
