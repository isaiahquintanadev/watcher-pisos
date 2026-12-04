import Link from "next/link";
import { Bookmark, ChevronLeft, ChevronRight, SlidersHorizontal, Radar, Search, X } from "lucide-react";
import { getFeed, pageSize, param, type FeedView, type SearchQuery } from "@/lib/catalog";
import { requireUser } from "@/lib/auth";
import { propertyTypes } from "@/lib/preferences";
import { number } from "@/lib/format";
import { Shell } from "./shell";
import { ListingCards } from "./listing-cards";
import { LiveFeed } from "./live-feed";

const pages = {
  new: { href: "/", title: "Novedades", sub: "Los últimos anuncios que coinciden con tus preferencias." },
  saved: { href: "/guardados", title: "Guardados", sub: "Tus anuncios, apuntes y cambios de precio en un solo sitio." },
  history: { href: "/historial", title: "Historial", sub: "Tus anuncios vistos o descartados." },
  unavailable: { href: "/no-disponibles", title: "No disponibles", sub: "Anuncios cuya retirada se ha confirmado en la web de origen." },
};

function hrefFor(path: string, query: SearchQuery, change: Record<string, string>) {
  const parts = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...change })) {
    if (typeof value === "string" && value) parts.set(key, value);
  }
  return parts.size ? `${path}?${parts}` : path;
}

export async function Feed({ view, query }: { view: FeedView; query: SearchQuery }) {
  const now = new Date();
  const user = await requireUser();
  const { href, title, sub } = pages[view];
  const { listings, page, total, zones, sources, stats } = await getFeed(user, view, query);
  const zone = param(query, "zona");
  const showState = view === "saved" || view === "history";
  const extra = ["agencia", "tipo", "q"].some((key) => param(query, key)) || (showState && Boolean(param(query, "estado")));
  const names = Object.fromEntries(sources.map((source) => [source.key, source.name]));
  const totalPages = Math.ceil(total / pageSize);
  const EmptyIcon = view === "saved" ? Bookmark : extra || zone ? Search : Radar;
  let emptyTitle = "Estás al día";
  let emptyText = "Las novedades aparecerán aquí cuando se detecten.";
  if (extra || zone) {
    emptyTitle = "No hay coincidencias";
    emptyText = "Prueba con otros filtros.";
  } else if (view === "saved") {
    emptyTitle = "Aún no tienes anuncios guardados";
    emptyText = "Pulsa el icono de marcador en un anuncio para guardarlo.";
  } else if (view === "history") {
    emptyTitle = "Aún no hay anuncios en tu historial";
    emptyText = "Cuando marques un anuncio como visto o descartado, aparecerá aquí.";
  } else if (view === "unavailable") {
    emptyTitle = "No hay anuncios retirados";
    emptyText = "Las retiradas confirmadas aparecerán aquí.";
  }
  return <Shell role={user.role} path={href}>
    <header className="page-heading">
      <h1>{title}</h1>
      <p>{sub}</p>
    </header>
    {stats && <LiveFeed initial={stats} snapshot={now.toISOString()} />}
    <div className="filter-stack">
      <div className="zone-pills" aria-label="Filtrar por zona">
        <Link aria-current={!zone ? "true" : undefined} href={hrefFor(href, query, { zona: "", pagina: "" })} scroll={false}>Todas las zonas</Link>
        {zones.map(({ slug, name }) => <Link key={slug} aria-current={zone === slug ? "true" : undefined} href={hrefFor(href, query, { zona: slug, pagina: "" })} scroll={false}>{name}</Link>)}
      </div>
      <details className="filter-panel" open={extra || undefined}>
        <summary><SlidersHorizontal size={17} aria-hidden /> Filtros{extra && <span className="status-dot good" />}</summary>
        <form action={href} className="filter-form">
          {zone && <input type="hidden" name="zona" value={zone} />}
          <label>Buscar<input type="search" name="q" maxLength={100} defaultValue={param(query, "q")} placeholder="Calle, zona o palabra clave…" /></label>
          <label>Agencia<select name="agencia" defaultValue={param(query, "agencia")}>
            <option value="">Todas</option>{sources.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
          </select></label>
          <label>Tipo de inmueble<select name="tipo" defaultValue={param(query, "tipo")}>
            <option value="">Todos</option>{propertyTypes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          {showState && <label>Estado<select name="estado" defaultValue={param(query, "estado")}>
            <option value="">Todos</option>{view === "saved" && <option value="activo">Sin descartar</option>}<option value="revisado">Visto</option>
            <option value="descartado">Descartado</option>
          </select></label>}
          <button className="button accent">Aplicar filtros</button>
          {extra && <Link className="button ghost" href={hrefFor(href, {}, { zona: zone })}><X size={16} aria-hidden /> Limpiar filtros</Link>}
        </form>
      </details>
    </div>
    <p className="results">{number.format(total)} {total === 1 ? "anuncio" : "anuncios"}</p>
    <ListingCards cards={listings} names={names} now={now} view={view} />
    {!listings.length && <section className="empty">
      <EmptyIcon size={34} strokeWidth={1.4} aria-hidden /><h2>{emptyTitle}</h2><p>{emptyText}</p>
      {page > 1 ? <Link className="button" href={hrefFor(href, query, { pagina: "1" })}>Ir a la primera página</Link> :
        (extra || zone) ? <Link className="button" href={href}>Quitar filtros</Link> : null}
    </section>}
    {totalPages > 1 && <nav className="pagination" aria-label="Páginas de resultados">
      {page > 1 && <Link className="button" href={hrefFor(href, query, { pagina: String(page - 1) })}><ChevronLeft size={17} aria-hidden /> Anterior</Link>}
      <span>{page} de {totalPages}</span>
      {page < totalPages && <Link className="button" href={hrefFor(href, query, { pagina: String(page + 1) })}>Siguiente <ChevronRight size={17} aria-hidden /></Link>}
    </nav>}
  </Shell>;
}
