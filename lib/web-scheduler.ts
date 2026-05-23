import "server-only";
import { prisma } from "@/lib/prisma";
import { runScan } from "@/worker/run";

type SchedulerState = {
  started: boolean;
  running: boolean;
  timer?: NodeJS.Timeout;
};

const globalForScheduler = globalThis as unknown as {
  watcherPisosScheduler?: SchedulerState;
};

const scheduler =
  globalForScheduler.watcherPisosScheduler ??
  ({
    started: false,
    running: false,
  } satisfies SchedulerState);

globalForScheduler.watcherPisosScheduler = scheduler;

export function startWebScheduler() {
  if (!shouldRunInsideWeb()) {
    return;
  }

  if (scheduler.started) {
    return;
  }

  scheduler.started = true;
  console.log("Scheduler web iniciado para watcher-pisos.");
  scheduleNextRun(5_000);
}

function shouldRunInsideWeb() {
  if (process.env.WEB_SCHEDULER_ENABLED === "false") {
    return false;
  }

  if (process.env.WEB_SCHEDULER_ENABLED === "true") {
    return true;
  }

  return process.env.NODE_ENV !== "production";
}

function scheduleNextRun(delayMs: number) {
  scheduler.timer = setTimeout(async () => {
    await runScheduledScan();
  }, delayMs);

  scheduler.timer.unref?.();
}

async function runScheduledScan() {
  if (scheduler.running) {
    scheduleNextRun(await getIntervalMs());
    return;
  }

  scheduler.running = true;

  try {
    await runScan();
  } catch (error) {
    console.error("El scheduler web no pudo completar el scan:", error);
  } finally {
    scheduler.running = false;
    scheduleNextRun(await getIntervalMs());
  }
}

async function getIntervalMs() {
  const settings = await prisma.searchSettings.findUnique({
    where: { id: "default" },
    select: { scanIntervalMinutes: true },
  });
  const minutes = Math.max(1, settings?.scanIntervalMinutes ?? 60);

  return minutes * 60 * 1000;
}
