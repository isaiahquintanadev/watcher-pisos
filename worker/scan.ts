import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { runScan } from "@/worker/run";

runScan()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
