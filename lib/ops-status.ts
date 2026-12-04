import { readFile } from "node:fs/promises";

export async function readOps<T>(name: "host" | "backup" | "restore") {
  const root = process.env.WATCHER_OPS_PATH;
  if (!root) return null;
  try {
    return JSON.parse(await readFile(`${root}/${name}.json`, "utf8")) as T;
  } catch {
    return null;
  }
}

export type HostMetrics = {
  at: string; cpuPercent: number; memoryUsedMiB: number; memoryTotalMiB: number;
  diskPercent: number; diskFreeBytes: number; filesystemBytes: number;
  web: string; worker: string; notifier: string; db: string;
};
export type BackupStatus = { at: string; status: string; bytes: number; reason: string };
