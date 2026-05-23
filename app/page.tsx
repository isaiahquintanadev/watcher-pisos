import Link from "next/link";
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
  score: number;
  firstSeenAt: Date;
  lastCheckedAt: Date;
  url: string;
  imageUrl: string | null;
  propertyType: string | null;
};

type DashboardData = {
  activeCount: number;
  opportunityCount: number;
  unavailableCount: number;
  latestScan: Date | null;
  latestScanFinishedAt: Date | null;
  latestScanOk: boolean | null;
  latestListingUpdate: Date | null;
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
    };
    const [
      activeCount,
      opportunityCount,
      unavailableCount,
      latestScan,
      latestListing,
      settings,
      listings,
      sourceRows,
      zoneRows,
      typeRows,
    ] = await Promise.all([
      prisma.listing.count({ where: { status: "ACTIVE" } }),
      prisma.listing.count({ where: { isOpportunity: true } }),
      prisma.listing.count({ where: { status: "UNAVAILABLE" } }),
      prisma.scanRun.findFirst({
        orderBy: { startedAt: "desc" },
        select: { startedAt: true, finishedAt: true, ok: true },
      }),
        prisma.listing.findFirst({
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
        prisma.searchSettings.findUnique({
          where: { id: "default" },
          select: { scanIntervalMinutes: true },
        }),
        prisma.listing.findMany({
        where,
        orderBy: [{ isOpportunity: "desc" }, { firstSeenAt: "desc" }],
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
          score: true,
          firstSeenAt: true,
          lastCheckedAt: true,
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
      activeCount,
      opportunityCount,
      unavailableCount,
      latestScan: latestScan?.startedAt ?? null,
      latestScanFinishedAt: latestScan?.finishedAt ?? null,
      latestScanOk: latestScan?.ok ?? null,
      latestListingUpdate: latestListing?.updatedAt ?? null,
      scanIntervalMinutes: settings?.scanIntervalMinutes ?? null,
      listings,
      sources: sourceRows.map((row) => row.source),
      zones: zoneRows.map((row) => row.zoneName),
      types: typeRows
        .map((row) => row.propertyType)
        .filter((type): type is string => Boolean(type)),
      dbAvailable: true,
    };
  } catch {
    return {
      activeCount: 0,
      opportunityCount: 0,
      unavailableCount: 0,
      latestScan: null,
      latestScanFinishedAt: null,
      latestScanOk: null,
      latestListingUpdate: null,
      scanIntervalMinutes: null,
      listings: [],
      sources: [],
      zones: [],
      types: [],
      dbAvailable: false,
    };
  }
}

function getEffectiveFilters(searchParams: SearchParams) {
  const hasAnyFilter = Object.values(searchParams).some(
    (value) => value !== undefined && value !== "",
  );

  return {
    fuente: searchParams.fuente,
    zona: searchParams.zona,
    estado: searchParams.estado,
    tipo: hasAnyFilter ? searchParams.tipo : "piso",
    precioMax: parseOptionalNumber(
      hasAnyFilter ? searchParams.precioMax : "320000",
    ),
    precioMin: parseOptionalNumber(searchParams.precioMin),
    superficieMin: parseOptionalNumber(searchParams.superficieMin),
    habitacionesMin: parseOptionalNumber(searchParams.habitacionesMin),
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

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const data = await getDashboardData(params);
  const resumen = [
    {
      etiqueta: "Activos",
      valor: String(data.activeCount),
      detalle: data.dbAvailable ? "Anuncios disponibles" : "DB no disponible",
    },
    {
      etiqueta: "Oportunidades",
      valor: String(data.opportunityCount),
      detalle: "Segun scoring actual",
    },
    {
      etiqueta: "No disponibles",
      valor: String(data.unavailableCount),
      detalle: "Pendiente de marcar por fuente",
    },
    {
      etiqueta: "Ultima revision",
      valor: formatDate(data.latestScanFinishedAt ?? data.latestScan),
      detalle:
        data.latestScanOk === null
          ? "Sin ejecuciones"
          : data.latestScanOk
            ? "Worker correcto"
            : "Worker con error",
    },
    {
      etiqueta: "Ultima actualizacion",
      valor: formatDate(data.latestListingUpdate),
      detalle: "Cambio mas reciente en anuncios",
    },
    {
      etiqueta: "Periodo",
      valor: data.scanIntervalMinutes ? `${data.scanIntervalMinutes} min` : "-",
      detalle: "Configurado para worker periodico",
    },
  ];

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
        </header>

        <section className="grid gap-3 py-5 sm:grid-cols-2 xl:grid-cols-6">
          {resumen.map((item) => (
            <article
              key={item.etiqueta}
              className="rounded-lg border border-[#d8c2aa] bg-[#fffdf9] p-4 shadow-[0_8px_24px_rgba(80,52,31,0.08)]"
            >
              <p className="text-sm text-[#887565]">{item.etiqueta}</p>
              <p className="mt-2 text-3xl font-semibold text-[#2b2118]">
                {item.valor}
              </p>
              <p className="mt-1 text-sm text-[#6f6255]">{item.detalle}</p>
            </article>
          ))}
        </section>

        <section className="mb-4 overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffdf9] shadow-sm">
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
              <Link
                href="/?tipo=piso&precioMax=320000"
                className="rounded-md border border-[#d8c2aa] bg-[#fffdf9] px-3 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
              >
                Restaurar vista base
              </Link>
            </div>
          </div>
          <form action="/" className="grid gap-3 p-4 lg:grid-cols-12">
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
                defaultValue={params.estado ?? ""}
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
            <div className="flex items-end gap-2 lg:col-span-8">
              <button className="rounded-md bg-[#7b4e2e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#5e361f]">
                Aplicar filtros
              </button>
              <Link
                href="/?vista=todo"
                className="rounded-md border border-[#d8c2aa] bg-[#fff8ed] px-4 py-2 text-sm font-semibold text-[#704626] hover:bg-[#efe1d0]"
              >
                Ver todo
              </Link>
            </div>
          </form>
        </section>

        <section className="overflow-hidden rounded-lg border border-[#d8c2aa] bg-[#fffdf9] shadow-[0_10px_30px_rgba(80,52,31,0.08)]">
          <div className="flex flex-col gap-2 border-b border-[#d8c2aa] bg-[#efe1d0] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-semibold text-[#2b2118]">
              Resultados
            </h2>
            <span className="text-sm font-medium text-[#6f6255]">
              {data.listings.length} anuncios visibles
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className="bg-[#6a4329] text-xs uppercase tracking-normal text-[#fff8ef]">
                <tr>
                  <th className="px-3 py-3 font-medium">Anuncio</th>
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
                    <td className="px-4 py-8 text-[#6f6255]" colSpan={11}>
                      {data.dbAvailable
                        ? "No hay anuncios que coincidan con los filtros."
                        : "No se puede conectar con PostgreSQL."}
                    </td>
                  </tr>
                ) : (
                  data.listings.map((anuncio) => (
                    <tr
                      key={anuncio.id}
                      className="align-top hover:bg-[#fbf6ef]"
                    >
                      <td className="max-w-[440px] px-3 py-3">
                        <div className="flex gap-3">
                          <div className="h-16 w-20 shrink-0 overflow-hidden rounded-md border border-[#e4d4c2] bg-[#efe1d0]">
                            {anuncio.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={anuncio.imageUrl}
                                alt=""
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
                            <p className="mt-1 text-xs text-[#887565]">
                              Detectado {formatDate(anuncio.firstSeenAt)} ·
                              Actualizado {formatDate(anuncio.lastCheckedAt)}
                            </p>
                          </div>
                        </div>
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
