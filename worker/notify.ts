import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { claimNotification, expireNotifications, processNotification } from "@/lib/notification-queue";
import { writeFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { administrativeAlerts, maintainData } from "./maintenance";

let maintenanceAt = 0;
let retentionAt = 0;
let alertsAt = 0;
async function main() {
  for (;;) {
    try {
      if (Date.now() >= maintenanceAt) {
        await expireNotifications();
        maintenanceAt = Date.now() + 60_000;
      }
      if (Date.now() >= retentionAt) {
        await maintainData();
        retentionAt = Date.now() + 6 * 3_600_000;
      }
      if (Date.now() >= alertsAt) {
        alertsAt = Date.now() + 5 * 60_000;
        void administrativeAlerts().catch(() => console.error("No se pudo comprobar el estado de mantenimiento"));
      }
      const job = await claimNotification();
      if (job) await processNotification(job);
      await writeFile("/tmp/watcher-notifier-heartbeat", "");
      await sleep(job ? 250 : 4000);
    } catch {
      console.error("La cola de avisos no está disponible. Se reintentará.");
      await sleep(15_000);
    }
  }
}

main().finally(() => prisma.$disconnect());
