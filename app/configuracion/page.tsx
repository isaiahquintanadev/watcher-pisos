import { revalidatePath } from "next/cache";
import Link from "next/link";
import { ZoneTagsInput } from "@/app/zone-tags-input";
import { ensureDefaultSearchConfig, getPropertyTypeLabel } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PROPERTY_TYPE_OPTIONS = [
  "apartamento",
  "atico",
  "casa",
  "chalet",
  "duplex",
  "piso",
];

type SourceScanStats = {
  source: string;
  foundCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  unavailableCount: number;
  errorCount: number;
  errorMessage?: string;
};

async function getConfigData() {
  await ensureDefaultSearchConfig();

  const [sources, zones, settings, listingCounts, latestScanRun] = await Promise.all([
    prisma.watchSource.findMany({ orderBy: { key: "asc" } }),
    prisma.watchZone.findMany({ orderBy: [{ priority: "desc" }, { name: "asc" }] }),
    prisma.searchSettings.findUniqueOrThrow({ where: { id: "default" } }),
    prisma.listing.groupBy({
      by: ["source", "status"],
      _count: { _all: true },
    }),
    prisma.scanRun.findFirst({
      orderBy: { startedAt: "desc" },
      select: {
        startedAt: true,
        finishedAt: true,
        ok: true,
        sourceStats: true,
      },
    }),
  ]);
  const lastScanStats = parseSourceScanStats(latestScanRun?.sourceStats);
  const statsBySource = new Map(
    sources.map((source) => {
      const counts = listingCounts.filter((row) => row.source === source.key);
      const totalListings = counts.reduce((sum, row) => sum + row._count._all, 0);
      const activeListings = counts
        .filter((row) => row.status === "ACTIVE")
        .reduce((sum, row) => sum + row._count._all, 0);
      const unavailableListings = counts
        .filter((row) => row.status === "UNAVAILABLE")
        .reduce((sum, row) => sum + row._count._all, 0);
      const latest = lastScanStats.find((stats) => stats.source === source.key);

      return [
        source.key,
        {
          totalListings,
          activeListings,
          unavailableListings,
          latest,
        },
      ];
    }),
  );

  return { sources, zones, settings, latestScanRun, statsBySource };
}

export default async function ConfiguracionPage() {
  const data = await getConfigData();

  return (
    <main className="min-h-screen bg-[#f4ede3] text-[#2b2118]">
      <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 lg:px-8">
        <header className="overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffaf4] shadow-sm">
          <div className="h-2 bg-[#7b4e2e]" />
          <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-[#7b4e2e]">watcher-pisos</p>
              <h1 className="mt-2 text-3xl font-semibold">Configuracion</h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[#6f6255]">
                Ajusta que fuentes se rastrean y que anuncios se guardan.
              </p>
            </div>
            <Link
              href="/"
              className="rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-3 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
            >
              Volver al panel
            </Link>
          </div>
        </header>

        <section className="mt-5 rounded-lg border border-[#d8c2aa] bg-[#fffdf9] p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Avisos</h2>
          <form action={updateSettings} className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Email para avisos">
              <input
                name="notificationEmail"
                type="email"
                defaultValue={data.settings.notificationEmail ?? ""}
                className="input"
                placeholder="tu@email.com"
              />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Se avisara solo cuando entren anuncios nuevos que coincidan con los tipos seleccionados.
              </p>
            </Field>
            <Field label="Revisar cada">
              <input
                name="scanIntervalMinutes"
                type="number"
                min="3"
                defaultValue={data.settings.scanIntervalMinutes}
                className="input"
              />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Minutos entre lecturas del worker. Para produccion rapida: 3-5.
              </p>
            </Field>
            <fieldset className="block text-sm font-semibold text-[#6f6255]">
              <legend>Tipos que generan aviso</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {PROPERTY_TYPE_OPTIONS.map((type) => (
                  <TypeCheckbox
                    key={type}
                    label={getPropertyTypeLabel(type)}
                    name="notificationTypes"
                    value={type}
                    defaultChecked={data.settings.notificationTypes.includes(type)}
                  />
                ))}
              </div>
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Si no marcas ninguno, no se enviaran avisos.
              </p>
            </fieldset>
            <div className="md:col-span-2">
              <SubmitButton>Guardar avisos</SubmitButton>
            </div>
          </form>
        </section>

        <section className="mt-5 rounded-lg border border-[#d8c2aa] bg-[#fffdf9] p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Fuentes</h2>
          <div className="mt-4 space-y-3">
            {data.sources.map((source) => (
              <form
                key={source.id}
                action={updateSource}
                className="grid gap-3 rounded-lg border border-[#eee3d8] bg-[#fffaf4] p-3 md:grid-cols-[120px_minmax(0,1fr)_120px_100px]"
              >
                <input type="hidden" name="id" value={source.id} />
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input name="isActive" type="checkbox" defaultChecked={source.isActive} />
                  {source.key}
                </label>
                <input name="listingUrl" defaultValue={source.listingUrl} className="input" />
                <input
                  name="crawlDelaySeconds"
                  type="number"
                  defaultValue={source.crawlDelaySeconds}
                  className="input"
                />
                <SubmitButton>Guardar</SubmitButton>
                <SourceStats stats={data.statsBySource.get(source.key)} />
              </form>
            ))}
          </div>
        </section>

        <section className="mt-5 rounded-lg border border-[#d8c2aa] bg-[#fffdf9] p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Zonas de busqueda</h2>
          <form action={updateZones} className="mt-4">
            <Field label="Zonas activas">
              <ZoneTagsInput initialTags={formatZoneTags(data.zones)} />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Usa barrios, municipios o codigos postales. Ejemplo:
                Astrabudua, 48950, Leioa, Elexalde.
              </p>
            </Field>
            <div className="mt-3">
              <SubmitButton>Guardar zonas</SubmitButton>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm font-semibold text-[#6f6255]">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function SubmitButton({ children }: { children: React.ReactNode }) {
  return (
    <button className="rounded-md bg-[#7b4e2e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#5e361f]">
      {children}
    </button>
  );
}

function SourceStats({
  stats,
}: {
  stats:
    | {
        totalListings: number;
        activeListings: number;
        unavailableListings: number;
        latest?: SourceScanStats;
      }
    | undefined;
}) {
  const latest = stats?.latest;

  return (
    <div className="grid gap-2 border-t border-[#eee3d8] pt-3 text-xs text-[#6f6255] md:col-span-4 md:grid-cols-6">
      <Stat label="Guardados" value={stats?.totalListings ?? 0} />
      <Stat label="Activos" value={stats?.activeListings ?? 0} />
      <Stat label="No disponibles" value={stats?.unavailableListings ?? 0} />
      <Stat label="Encontrados ult." value={latest?.foundCount ?? "-"} />
      <Stat label="Omitidos ult." value={latest?.skippedCount ?? "-"} />
      <Stat
        label="Errores ult."
        value={latest?.errorCount ?? "-"}
        title={latest?.errorMessage}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  title,
}: {
  label: string;
  value: number | string;
  title?: string;
}) {
  return (
    <div title={title} className="rounded-md bg-[#fffdf9] px-2 py-2">
      <div className="font-semibold text-[#887565]">{label}</div>
      <div className="mt-1 text-base font-semibold text-[#704626]">{value}</div>
    </div>
  );
}

function TypeCheckbox({
  label,
  name,
  value,
  defaultChecked,
}: {
  label: string;
  name: string;
  value: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="cursor-pointer">
      <input
        name={name}
        value={value}
        type="checkbox"
        defaultChecked={defaultChecked}
        className="peer sr-only"
      />
      <span className="block rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-3 py-2 text-sm font-semibold text-[#704626] transition peer-checked:border-[#7b4e2e] peer-checked:bg-[#7b4e2e] peer-checked:text-white hover:bg-[#efe1d0] peer-checked:hover:bg-[#6a4329]">
        {label}
      </span>
    </label>
  );
}

async function updateSettings(formData: FormData) {
  "use server";

  const notificationEmail = String(formData.get("notificationEmail") ?? "").trim();
  const scanIntervalMinutes = Math.max(
    3,
    parseOptionalInt(formData.get("scanIntervalMinutes")) ?? 5,
  );

  await prisma.searchSettings.update({
    where: { id: "default" },
    data: {
      notificationEmail: notificationEmail || null,
      notificationTypes: formData.getAll("notificationTypes").map(String),
      scanIntervalMinutes,
    },
  });

  revalidatePath("/");
  revalidatePath("/configuracion");
}

async function updateSource(formData: FormData) {
  "use server";

  await prisma.watchSource.update({
    where: { id: String(formData.get("id")) },
    data: {
      isActive: formData.get("isActive") === "on",
      listingUrl: String(formData.get("listingUrl") ?? "").trim(),
      crawlDelaySeconds: parseOptionalInt(formData.get("crawlDelaySeconds")) ?? 30,
    },
  });

  revalidatePath("/");
  revalidatePath("/configuracion");
}

async function updateZones(formData: FormData) {
  "use server";

  const zones = parseZoneLines(formData.get("zones"));

  await prisma.watchZone.updateMany({
    data: { isActive: false },
  });

  for (const [index, zone] of zones.entries()) {
    await prisma.watchZone.upsert({
      where: { slug: zone.slug },
      update: {
        name: zone.name,
        keywords: zone.keywords,
        postalCodes: zone.postalCodes,
        priority: zones.length - index,
        isActive: true,
      },
      create: {
        name: zone.name,
        slug: zone.slug,
        keywords: zone.keywords,
        postalCodes: zone.postalCodes,
        priority: zones.length - index,
        isActive: true,
      },
    });
  }

  revalidatePath("/");
  revalidatePath("/configuracion");
}

function formatZoneTags(
  zones: Awaited<ReturnType<typeof getConfigData>>["zones"],
) {
  return zones
    .filter((zone) => zone.isActive)
    .map((zone) => ({
      label: zone.name,
      value: zone.name,
    }));
}

function parseZoneLines(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((name) => {
      const keywords = [name];
      const postalCodes = /^\d{4,5}$/.test(name) ? [name] : [];

      return {
        name,
        slug: normalizeForSlug(name),
        keywords,
        postalCodes,
      };
    })
    .filter((zone, index, zones) => zones.findIndex((item) => item.slug === zone.slug) === index);
}

function normalizeForSlug(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseOptionalInt(value: FormDataEntryValue | null) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseSourceScanStats(value: unknown): SourceScanStats[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(isSourceScanStats);
}

function isSourceScanStats(value: unknown): value is SourceScanStats {
  if (!value || typeof value !== "object") {
    return false;
  }

  const stats = value as Record<string, unknown>;

  return (
    typeof stats.source === "string" &&
    typeof stats.foundCount === "number" &&
    typeof stats.createdCount === "number" &&
    typeof stats.updatedCount === "number" &&
    typeof stats.skippedCount === "number" &&
    typeof stats.unavailableCount === "number" &&
    typeof stats.errorCount === "number"
  );
}
