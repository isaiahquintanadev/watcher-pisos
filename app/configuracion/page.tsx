import { revalidatePath } from "next/cache";
import Link from "next/link";
import { ensureDefaultSearchConfig } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

async function getConfigData() {
  await ensureDefaultSearchConfig();

  const [sources, zones, settings] = await Promise.all([
    prisma.watchSource.findMany({ orderBy: { key: "asc" } }),
    prisma.watchZone.findMany({ orderBy: [{ priority: "desc" }, { name: "asc" }] }),
    prisma.searchSettings.findUniqueOrThrow({ where: { id: "default" } }),
  ]);

  return { sources, zones, settings };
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
          <h2 className="text-lg font-semibold">Reglas de guardado</h2>
          <form action={updateSettings} className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Tipos permitidos">
              <input
                name="allowedTypes"
                defaultValue={data.settings.allowedTypes.join(", ")}
                className="input"
              />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Ejemplo: piso, chalet, casa, atico, duplex. Si lo dejas vacio, admite todos.
              </p>
            </Field>
            <Field label="Palabras excluidas">
              <input
                name="excludedKeywords"
                defaultValue={data.settings.excludedKeywords.join(", ")}
                className="input"
              />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Se compara contra titulo y descripcion normalizados.
              </p>
            </Field>
            <Field label="Precio maximo">
              <input name="maxPrice" type="number" defaultValue={data.settings.maxPrice ?? ""} className="input" />
            </Field>
            <Field label="Superficie minima">
              <input name="minArea" type="number" defaultValue={data.settings.minArea ?? ""} className="input" />
            </Field>
            <Field label="Habitaciones minimas">
              <input name="minRooms" type="number" defaultValue={data.settings.minRooms ?? ""} className="input" />
            </Field>
            <Field label="Periodo de scraping (minutos)">
              <input
                name="scanIntervalMinutes"
                type="number"
                min="1"
                defaultValue={data.settings.scanIntervalMinutes}
                className="input"
              />
              <p className="mt-1 text-xs font-normal text-[#887565]">
                Lo usa el scheduler web en desarrollo y el worker periodico en produccion.
              </p>
            </Field>
            <div className="md:col-span-2">
              <SubmitButton>Guardar reglas</SubmitButton>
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
              </form>
            ))}
          </div>
        </section>

        <section className="mt-5 rounded-lg border border-[#d8c2aa] bg-[#fffdf9] p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Zonas</h2>
          <div className="mt-4 space-y-3">
            {data.zones.map((zone) => (
              <form
                key={zone.id}
                action={updateZone}
                className="grid gap-3 rounded-lg border border-[#eee3d8] bg-[#fffaf4] p-3 md:grid-cols-[140px_minmax(0,1fr)_180px_90px_100px]"
              >
                <input type="hidden" name="id" value={zone.id} />
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input name="isActive" type="checkbox" defaultChecked={zone.isActive} />
                  {zone.name}
                </label>
                <input name="keywords" defaultValue={zone.keywords.join(", ")} className="input" />
                <input name="postalCodes" defaultValue={zone.postalCodes.join(", ")} className="input" />
                <input name="priority" type="number" defaultValue={zone.priority} className="input" />
                <SubmitButton>Guardar</SubmitButton>
              </form>
            ))}
          </div>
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

async function updateSettings(formData: FormData) {
  "use server";

  await prisma.searchSettings.update({
    where: { id: "default" },
    data: {
      allowedTypes: parseList(formData.get("allowedTypes")),
      excludedKeywords: parseList(formData.get("excludedKeywords")),
      maxPrice: parseOptionalInt(formData.get("maxPrice")),
      minArea: parseOptionalInt(formData.get("minArea")),
      minRooms: parseOptionalInt(formData.get("minRooms")),
      scanIntervalMinutes: Math.max(1, parseOptionalInt(formData.get("scanIntervalMinutes")) ?? 60),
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

async function updateZone(formData: FormData) {
  "use server";

  await prisma.watchZone.update({
    where: { id: String(formData.get("id")) },
    data: {
      isActive: formData.get("isActive") === "on",
      keywords: parseList(formData.get("keywords")),
      postalCodes: parseList(formData.get("postalCodes")),
      priority: parseOptionalInt(formData.get("priority")) ?? 0,
    },
  });

  revalidatePath("/");
  revalidatePath("/configuracion");
}

function parseList(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseOptionalInt(value: FormDataEntryValue | null) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}
