export const number = new Intl.NumberFormat("es-ES");
export const money = (price: number | null) => price === null ? "Precio a consultar" : `${number.format(price)} €`;
export const madridDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid", dateStyle: "medium", timeStyle: "short",
});
const madridDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid", dateStyle: "short" });

export function madridMidnight(now = new Date()) {
  const midnight = new Date(madridDay.format(now) + "T00:00:00Z");
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Madrid", timeZoneName: "shortOffset",
  }).formatToParts(midnight);
  const offset = Number(parts.find((part) => part.type === "timeZoneName")?.value.replace("GMT", "") ?? 1);
  return new Date(midnight.getTime() - offset * 3_600_000);
}

const relative = new Intl.RelativeTimeFormat("es-ES", { numeric: "always" });
export function detectedAgo(date: Date, now: Date) {
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  if (minutes === 0) return "Detectado ahora";
  if (minutes < 60) return `Detectado ${relative.format(-minutes, "minute")}`;
  if (minutes < 1440) return `Detectado ${relative.format(-Math.floor(minutes / 60), "hour")}`;
  return `Detectado ${relative.format(-Math.floor(minutes / 1440), "day")}`;
}

export function publicUrl(value: string | null, httpsOnly = false) {
  try {
    const url = new URL(value ?? "");
    return !url.username && !url.password && (url.protocol === "https:" || (!httpsOnly && url.protocol === "http:"))
      ? url.href : null;
  } catch {
    return null;
  }
}
