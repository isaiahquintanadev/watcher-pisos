import Link from "next/link";
import { revalidatePath } from "next/cache";
import { AutoSubmitFilters } from "@/app/auto-submit-filters";
import { getPropertyTypeLabel, inferPropertyType } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type SearchParams = {
  fuente?: string;
  zona?: string;
  estado?: string;
  tipo?: string;
  precioMax?: string;
  precioMin?: string;
  superficieMin?: string;
  habitacionesMin?: string;
  vista?: string;
};

type ListingRow = {
  id: string;
  title: string;
  zoneName: string;
  source: string;
  price: number | null;
  area: number | null;
  rooms: number | null;
  pricePerSquare: number | null;
  status: string;
  isOpportunity: boolean;
  isFavorite: boolean;
  score: number;
  firstSeenAt: Date;
  lastCheckedAt: Date;
  seenAt: Date | null;
  dismissedAt: Date | null;
  url: string;
  imageUrl: string | null;
  propertyType: string | null;
};

type DashboardData = {
  totalCount: number;
  latestListingUpdate: Date | null;
  latestScanAt: Date | null;
  latestScanFinishedAt: Date | null;
  latestScanOk: boolean | null;
  scanIntervalMinutes: number | null;
  listings: ListingRow[];
  sources: string[];
  zones: string[];
  types: string[];
  dbAvailable: boolean;
};

async function getDashboardData(
  searchParams: SearchParams,
): Promise<DashboardData> {
  try {
    const filters = getEffectiveFilters(searchParams);
    const where = {
      ...(filters.fuente ? { source: filters.fuente } : {}),
      ...(filters.zona ? { zoneName: filters.zona } : {}),
      ...(filters.estado
        ? { status: filters.estado as "ACTIVE" | "UNAVAILABLE" | "REMOVED" }
        : {}),
      ...(filters.tipo ? buildTypeFilter(filters.tipo) : {}),
      ...(filters.precioMin || filters.precioMax
        ? {
            price: {
              ...(filters.precioMin ? { gte: filters.precioMin } : {}),
              ...(filters.precioMax ? { lte: filters.precioMax } : {}),
            },
          }
        : {}),
      ...(filters.superficieMin
        ? { area: { gte: filters.superficieMin } }
        : {}),
      ...(filters.habitacionesMin
        ? { rooms: { gte: filters.habitacionesMin } }
        : {}),
      ...(filters.reviewState === "main" ? { dismissedAt: null } : {}),
      ...(filters.reviewState === "historico"
        ? { dismissedAt: { not: null } }
        : {}),
    };
    const [
      totalCount,
      latestListing,
      latestScanRun,
      settings,
      listings,
      sourceRows,
      zoneRows,
      typeRows,
    ] = await Promise.all([
      prisma.listing.count(),
      prisma.listing.findFirst({
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true },
      }),
      prisma.scanRun.findFirst({
        orderBy: { startedAt: "desc" },
        select: {
          startedAt: true,
          finishedAt: true,
          ok: true,
        },
      }),
      prisma.searchSettings.findUnique({
        where: { id: "default" },
        select: { scanIntervalMinutes: true },
      }),
      prisma.listing.findMany({
        where,
        orderBy: [
          { score: "desc" },
          { firstSeenAt: "desc" },
        ],
        take: 50,
        select: {
          id: true,
          title: true,
          zoneName: true,
          source: true,
          price: true,
          area: true,
          rooms: true,
          pricePerSquare: true,
          status: true,
          isOpportunity: true,
          isFavorite: true,
          score: true,
          firstSeenAt: true,
          lastCheckedAt: true,
          seenAt: true,
          dismissedAt: true,
          url: true,
          imageUrl: true,
          propertyType: true,
        },
      }),
      prisma.listing.findMany({
        distinct: ["source"],
        orderBy: { source: "asc" },
        select: { source: true },
      }),
      prisma.listing.findMany({
        distinct: ["zoneName"],
        orderBy: { zoneName: "asc" },
        select: { zoneName: true },
      }),
      prisma.listing.findMany({
        distinct: ["propertyType"],
        where: { propertyType: { not: null } },
        orderBy: { propertyType: "asc" },
        select: { propertyType: true },
      }),
    ]);

    return {
      totalCount,
      latestListingUpdate: latestListing?.updatedAt ?? null,
      latestScanAt: latestScanRun?.startedAt ?? null,
      latestScanFinishedAt: latestScanRun?.finishedAt ?? null,
      latestScanOk: latestScanRun?.ok ?? null,
      scanIntervalMinutes: settings?.scanIntervalMinutes ?? null,
      listings,
      sources: sourceRows.map((row) => row.source),
      zones: zoneRows.map((row) => row.zoneName),
      types: typeRows
        .map((row) => row.propertyType)
        .filter((type): type is string => Boolean(type)),
      dbAvailable: true,
    };
  } catch (error) {
    console.error("No se pudieron cargar los datos del dashboard:", error);

    return {
      totalCount: 0,
      latestListingUpdate: null,
      latestScanAt: null,
      latestScanFinishedAt: null,
      latestScanOk: null,
      scanIntervalMinutes: null,
      listings: [],
      sources: [],
      zones: [],
      types: [],
      dbAvailable: false,
    };
  }
}

async function toggleListingFavorite(formData: FormData) {
  "use server";

  const id = String(formData.get("id") ?? "");
  const nextValue = formData.get("nextValue") === "true";

  if (!id) {
    return;
  }

  await prisma.listing.update({
    where: { id },
    data: { isFavorite: nextValue },
  });

  revalidatePath("/");
}

async function markListingSeen(formData: FormData) {
  "use server";

  const id = String(formData.get("id") ?? "");

  if (!id) {
    return;
  }

  await prisma.listing.update({
    where: { id },
    data: { seenAt: new Date() },
  });

  revalidatePath("/");
}

async function dismissListing(formData: FormData) {
  "use server";

  const id = String(formData.get("id") ?? "");

  if (!id) {
    return;
  }

  await prisma.listing.update({
    where: { id },
    data: {
      dismissedAt: new Date(),
      seenAt: new Date(),
    },
  });

  revalidatePath("/");
}

async function restoreListing(formData: FormData) {
  "use server";

  const id = String(formData.get("id") ?? "");

  if (!id) {
    return;
  }

  await prisma.listing.update({
    where: { id },
    data: { dismissedAt: null },
  });

  revalidatePath("/");
}

function getEffectiveFilters(searchParams: SearchParams) {
  const hasAnyFilter = Object.values(searchParams).some(
    (value) => value !== undefined && value !== "",
  );
  const defaultStatus =
    searchParams.vista === "todo"
      ? undefined
      : searchParams.vista === "historico"
        ? undefined
        : "ACTIVE";

  return {
    fuente: searchParams.fuente,
    zona: searchParams.zona,
    estado: searchParams.estado ?? defaultStatus,
    tipo: hasAnyFilter ? searchParams.tipo : "piso",
    precioMax: parseOptionalNumber(
      hasAnyFilter ? searchParams.precioMax : "320000",
    ),
    precioMin: parseOptionalNumber(searchParams.precioMin),
    superficieMin: parseOptionalNumber(searchParams.superficieMin),
    habitacionesMin: parseOptionalNumber(searchParams.habitacionesMin),
    reviewState:
      searchParams.vista === "todo"
        ? undefined
        : searchParams.vista === "historico"
          ? "historico"
          : "main",
  };
}

function buildTypeFilter(type: string) {
  return { propertyType: type };
}

function parseOptionalNumber(value?: string) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatNumber(value: number | null, suffix = "") {
  if (value === null) {
    return "-";
  }

  return `${new Intl.NumberFormat("es-ES").format(value)}${suffix}`;
}

function formatDate(value: Date | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

function valueOrDefault(value: string | undefined, fallback: string) {
  return value ?? fallback;
}

function defaultTypeValue(params: SearchParams) {
  return params.vista === "todo" ? "" : valueOrDefault(params.tipo, "piso");
}

function defaultPriceMaxValue(params: SearchParams) {
  return params.vista === "todo"
    ? ""
    : valueOrDefault(params.precioMax, "320000");
}

function defaultStatusValue(params: SearchParams) {
  if (params.estado) {
    return params.estado;
  }

  if (params.vista === "todo") {
    return "";
  }

  return params.vista === "historico" ? "" : "ACTIVE";
}

function isHistoryView(params: SearchParams) {
  return params.vista === "historico";
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const data = await getDashboardData(params);

  return (
    <main className="min-h-screen bg-[#f4ede3] text-[#2b2118]">
      <div className="mx-auto flex min-h-screen w-full max-w-[1500px] flex-col px-4 py-4 sm:px-6 lg:px-8">
        <header className="overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffaf4] shadow-sm">
          <div className="h-2 bg-[#7b4e2e]" />
          <div className="flex flex-col gap-5 px-5 py-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-[#7b4e2e]">
                watcher-pisos
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-normal text-[#2b2118]">
                Anuncios inmobiliarios
              </h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[#6f6255]">
                Panel de revision para anuncios detectados en inmobiliarias
                locales.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/configuracion"
                className="rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-3 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
              >
                Configuracion
              </Link>
              <div className="rounded-md border border-[#d8c2aa] bg-[#fffaf4] px-3 py-2 text-sm font-medium text-[#704626] shadow-sm">
                {data.dbAvailable ? "DB conectada" : "DB pendiente"}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-[#eee3d8] bg-[#fffaf4] px-5 py-2 text-xs text-[#887565]">
            <span>
              Total encontrados:{" "}
              <strong className="font-semibold text-[#704626]">
                {formatNumber(data.totalCount)}
              </strong>
            </span>
            <span>
              Ultimo scan:{" "}
              <strong className="font-semibold text-[#704626]">
                {formatDate(data.latestScanFinishedAt ?? data.latestScanAt)}
              </strong>
              {data.latestScanAt && !data.latestScanFinishedAt ? (
                <strong className="ml-1 font-semibold text-[#9a611e]">
                  en curso
                </strong>
              ) : null}
              {data.latestScanOk === false && data.latestScanFinishedAt ? (
                <strong className="ml-1 font-semibold text-[#9a2f1e]">
                  con error
                </strong>
              ) : null}
            </span>
            <span>
              Ultimo cambio:{" "}
              <strong className="font-semibold text-[#704626]">
                {formatDate(data.latestListingUpdate)}
              </strong>
            </span>
            <span>
              Se actualiza cada{" "}
              <strong className="font-semibold text-[#704626]">
                {data.scanIntervalMinutes ? `${data.scanIntervalMinutes} min` : "-"}
              </strong>
            </span>
          </div>
        </header>

        <section className="my-4 overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffdf9] shadow-sm">
          <div className="border-b border-[#eee3d8] bg-[#fff8ed] px-4 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#2b2118]">
                  Filtros
                </h2>
                <p className="mt-1 text-sm text-[#6f6255]">
                  Vista por defecto: pisos hasta 320.000 EUR.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/?tipo=piso&precioMax=320000"
                  className="rounded-md border border-[#d8c2aa] bg-[#fffdf9] px-3 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
                >
                  Restaurar vista base
                </Link>
                <Link
                  href={
                    isHistoryView(params)
                      ? "/?tipo=piso&precioMax=320000"
                      : "/?vista=historico"
                  }
                  className="rounded-md border border-[#d8c2aa] bg-[#fffdf9] px-3 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
                >
                  {isHistoryView(params) ? "Ver principal" : "Ver historico"}
                </Link>
              </div>
            </div>
          </div>
          <AutoSubmitFilters>
            {params.vista ? (
              <input type="hidden" name="vista" value={params.vista} />
            ) : null}
            <FilterField label="Tipo" className="lg:col-span-2">
              <select
                name="tipo"
                defaultValue={defaultTypeValue(params)}
                className="input"
              >
                <option value="">Todos</option>
                {data.types.map((type) => (
                  <option key={type} value={type}>
                    {getPropertyTypeLabel(type)}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Precio min." className="lg:col-span-2">
              <input
                name="precioMin"
                type="number"
                defaultValue={params.precioMin ?? ""}
                className="input"
              />
            </FilterField>
            <FilterField label="Precio max." className="lg:col-span-2">
              <input
                name="precioMax"
                type="number"
                defaultValue={defaultPriceMaxValue(params)}
                className="input"
              />
            </FilterField>
            <FilterField label="Zona" className="lg:col-span-2">
              <select
                name="zona"
                defaultValue={params.zona ?? ""}
                className="input"
              >
                <option value="">Todas</option>
                {data.zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Fuente" className="lg:col-span-2">
              <select
                name="fuente"
                defaultValue={params.fuente ?? ""}
                className="input"
              >
                <option value="">Todas</option>
                {data.sources.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Estado" className="lg:col-span-2">
              <select
                name="estado"
                defaultValue={defaultStatusValue(params)}
                className="input"
              >
                <option value="">Todos</option>
                <option value="ACTIVE">Activo</option>
                <option value="UNAVAILABLE">No disponible</option>
                <option value="REMOVED">Eliminado</option>
              </select>
            </FilterField>
            <FilterField label="M2 min." className="lg:col-span-2">
              <input
                name="superficieMin"
                type="number"
                defaultValue={params.superficieMin ?? ""}
                className="input"
              />
            </FilterField>
            <FilterField label="Hab. min." className="lg:col-span-2">
              <input
                name="habitacionesMin"
                type="number"
                defaultValue={params.habitacionesMin ?? ""}
                className="input"
              />
            </FilterField>
          </AutoSubmitFilters>
        </section>

        <section className="overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffdf9] shadow-[0_10px_30px_rgba(80,52,31,0.08)]">
          <div className="flex flex-col gap-2 border-b border-[#d8c2aa] bg-[#efe1d0] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-semibold text-[#2b2118]">
              Resultados
            </h2>
            <span className="text-sm font-medium text-[#6f6255]">
              {data.listings.length} visibles de {formatNumber(data.totalCount)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className="bg-[#6a4329] text-xs uppercase tracking-normal text-[#fff8ef]">
                <tr>
                  <th className="px-3 py-3 font-medium">Anuncio</th>
                  <th className="px-3 py-3 font-medium">Marca</th>
                  <th className="px-3 py-3 font-medium">Tipo</th>
                  <th className="px-3 py-3 font-medium">Zona</th>
                  <th className="px-3 py-3 font-medium">Fuente</th>
                  <th className="px-3 py-3 font-medium">Precio</th>
                  <th className="px-3 py-3 font-medium">M2</th>
                  <th className="px-3 py-3 font-medium">Hab.</th>
                  <th className="px-3 py-3 font-medium">EUR/m2</th>
                  <th className="px-3 py-3 font-medium">Score</th>
                  <th className="px-3 py-3 font-medium">Visto</th>
                  <th className="px-3 py-3 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eee3d8]">
                {data.listings.length === 0 ? (
                  <tr>
                    <td className="px-4 py-8 text-[#6f6255]" colSpan={12}>
                      {data.dbAvailable
                        ? "No hay anuncios que coincidan con los filtros."
                        : "No se puede conectar con PostgreSQL."}
                    </td>
                  </tr>
                ) : (
                  data.listings.map((anuncio) => (
                    <tr
                      key={anuncio.id}
                      className={
                        anuncio.isFavorite
                          ? "align-top bg-[#fff3d8] hover:bg-[#ffedc1]"
                          : "align-top hover:bg-[#fbf6ef]"
                      }
                    >
                      <td className="max-w-[440px] px-3 py-3">
                        <div className="flex gap-3">
                          <div className="h-16 w-20 shrink-0 overflow-hidden rounded-md border border-[#e4d4c2] bg-[#efe1d0]">
                            {anuncio.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={anuncio.imageUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div>
                            <a
                              className="font-semibold leading-5 text-[#2b2118] underline-offset-4 hover:underline"
                              href={anuncio.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {anuncio.title}
                            </a>
                            {!anuncio.seenAt ? (
                              <form action={markListingSeen} className="ml-2 inline">
                                <input type="hidden" name="id" value={anuncio.id} />
                                <button
                                  type="submit"
                                  className="align-baseline rounded-md border border-[#cfa76d] bg-[#fff4da] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-normal text-[#7a4b16] hover:bg-[#ffe8b4]"
                                  title="Marcar como visto"
                                >
                                  Nuevo
                                </button>
                              </form>
                            ) : null}
                            <p className="mt-1 text-xs text-[#887565]">
                              Detectado {formatDate(anuncio.firstSeenAt)} ·
                              Actualizado {formatDate(anuncio.lastCheckedAt)}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {anuncio.dismissedAt ? (
                                <form action={restoreListing}>
                                  <input type="hidden" name="id" value={anuncio.id} />
                                  <button
                                    type="submit"
                                    className="rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-2 py-1 text-xs font-semibold text-[#704626] hover:bg-[#efe1d0]"
                                  >
                                    Restaurar
                                  </button>
                                </form>
                              ) : (
                                <form action={dismissListing}>
                                  <input type="hidden" name="id" value={anuncio.id} />
                                  <button
                                    type="submit"
                                    className="rounded-md border border-[#e0cfc0] bg-white px-2 py-1 text-xs font-semibold text-[#8b6d56] hover:bg-[#fbf6ef]"
                                  >
                                    Descartar
                                  </button>
                                </form>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <form action={toggleListingFavorite}>
                          <input type="hidden" name="id" value={anuncio.id} />
                          <input
                            type="hidden"
                            name="nextValue"
                            value={anuncio.isFavorite ? "false" : "true"}
                          />
                          <button
                            type="submit"
                            className={
                              anuncio.isFavorite
                                ? "rounded-md bg-[#8a5a23] px-2 py-1 text-xs font-semibold text-white shadow-sm hover:bg-[#6f431b]"
                                : "rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-2 py-1 text-xs font-semibold text-[#704626] hover:bg-[#efe1d0]"
                            }
                          >
                            {anuncio.isFavorite ? "Marcado" : "Marcar"}
                          </button>
                        </form>
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {getPropertyTypeLabel(
                          anuncio.propertyType ??
                            inferPropertyType(anuncio.title),
                        )}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {anuncio.zoneName}
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-2 py-1 text-xs font-medium text-[#7b4e2e]">
                          {anuncio.source}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-semibold text-[#2b2118]">
                        {formatNumber(anuncio.price, " EUR")}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {formatNumber(anuncio.area)}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {formatNumber(anuncio.rooms)}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {formatNumber(anuncio.pricePerSquare, " EUR")}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {anuncio.score}
                      </td>
                      <td className="px-3 py-3 text-[#6f6255]">
                        {formatDate(anuncio.lastCheckedAt)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            anuncio.isOpportunity
                              ? "rounded-md bg-[#5f7f3f] px-2 py-1 text-xs font-semibold text-white"
                              : "rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-2 py-1 text-xs font-medium text-[#7b4e2e]"
                          }
                        >
                          {anuncio.isOpportunity
                            ? "Oportunidad"
                            : anuncio.dismissedAt
                              ? "Descartado"
                              : anuncio.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function FilterField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`block text-sm font-semibold text-[#6f6255] ${className ?? ""}`}
    >
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}
