import Link from "next/link";
import { ArrowLeft, ArrowUpRight, MapPin } from "lucide-react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { detectedAgo, madridDate, money, number, publicUrl } from "@/lib/format";
import { eventLabels } from "@/lib/preferences";
import { saveNotes } from "@/app/actions";
import { Shell } from "@/app/components/shell";
import { ListingImage } from "@/app/components/listing-image";
import { DetailActions } from "@/app/components/listing-cards";
import { FeedbackForm } from "@/app/components/feedback-form";

const percent = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 1, signDisplay: "always" });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const listing = await prisma.listing.findUnique({
    where: { id }, include: { personal: { where: { userId: user.id } }, events: { orderBy: [{ occurredAt: "desc" }, { id: "desc" }] } },
  });
  if (!listing) notFound();
  const agency = await prisma.watchSource.findUnique({ where: { key: listing.source }, select: { name: true } });
  const original = publicUrl(listing.url);
  const active = listing.status === "ACTIVE";
  const personal = listing.personal[0];
  const prices = listing.events.filter((event) => event.newPrice !== null &&
    ["PRICE_UP", "PRICE_DOWN", "DETECTED"].includes(event.kind)).reverse();
  const latest = prices.findLast((event) => event.oldPrice !== null && event.newPrice !== null);
  const chart = prices.slice(-36);
  const min = Math.min(...chart.map((event) => event.newPrice!));
  const max = Math.max(...chart.map((event) => event.newPrice!));
  const points = chart.map((event, index) => {
    return `${10 + index * 480 / Math.max(chart.length - 1, 1)},${12 + (max - event.newPrice!) * 96 / Math.max(max - min, 1)}`;
  }).join(" ");
  const features = [
    listing.area !== null && `${number.format(listing.area)} m²`,
    listing.rooms !== null && `${number.format(listing.rooms)} habitaciones`,
    listing.pricePerSquare !== null && `${number.format(listing.pricePerSquare)} €/m²`,
    listing.hasElevator && "Ascensor", listing.hasTerrace && "Terraza", listing.hasGarage && "Garaje",
    listing.hasStorageRoom && "Trastero",
  ].filter(Boolean) as string[];

  return <Shell role={user.role} path="">
    <Link href={listing.unavailableSince ? "/no-disponibles" : "/"} className="button ghost back"><ArrowLeft size={17} aria-hidden /> {listing.unavailableSince ? "No disponibles" : "Novedades"}</Link>
    <div className="detail-grid">
      <article className="surface detail-summary">
        <ListingImage src={publicUrl(listing.imageUrl, true)} eager />
        <div className="detail-body">
          <p className="location"><MapPin size={16} aria-hidden />{listing.zoneName} · {agency?.name ?? listing.source}</p>
          <h1>{listing.title}</h1>
          <p className="price">{money(listing.price)}</p>
          <p className="muted"><time dateTime={listing.firstSeenAt.toISOString()} title={madridDate.format(listing.firstSeenAt)}>{detectedAgo(listing.firstSeenAt, new Date())}</time></p>
          {!active && <p className="muted">No disponible{listing.unavailableSince && <> desde <time dateTime={listing.unavailableSince.toISOString()}>{madridDate.format(listing.unavailableSince)}</time></>}</p>}
          <p className="muted">Última comprobación {madridDate.format(listing.lastCheckedAt)}</p>
          {features.length > 0 && <ul className="feature-tags">{features.map((feature) => <li key={feature}>{feature}</li>)}</ul>}
          {original && <a className="button accent" href={original} rel="noreferrer" target="_blank">Abrir anuncio original <ArrowUpRight size={17} aria-hidden /></a>}
          {active && <DetailActions id={id} personal={personal} />}
        </div>
        {listing.description && <section className="detail-body detail-description"><h2>Descripción</h2><p>{listing.description}</p></section>}
      </article>
      <div className="stack">
        <section className="surface section-pad">
          <h2>Mis apuntes</h2>
          <FeedbackForm action={saveNotes.bind(null, id)} label="Guardar apuntes">
            <label>Apuntes privados<textarea name="notes" rows={4} maxLength={4000} defaultValue={personal?.notes ?? ""} placeholder="Ideas para la próxima revisión…" /></label>
          </FeedbackForm>
        </section>
        <section className="surface section-pad">
          <h2>Historial de cambios</h2>
          {latest && latest.oldPrice != null && latest.newPrice != null && <p className="callout">
            {money(latest.oldPrice)} → {money(latest.newPrice)} · {latest.newPrice < latest.oldPrice ? "Bajó" : "Subió"} {money(Math.abs(latest.newPrice - latest.oldPrice))}
            {latest.oldPrice > 0 && ` (${percent.format((latest.newPrice - latest.oldPrice) / latest.oldPrice)})`}
          </p>}
          {chart.length >= 2 && <figure className="price-chart">
            <svg viewBox="0 0 500 122" role="img" aria-label="Evolución de los precios registrados en orden cronológico">
              <path d="M10 108H490 M10 60H490 M10 12H490" stroke="#ded8cd" fill="none" strokeDasharray="4 5" />
              <polyline points={points} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <figcaption>{money(chart[0].newPrice)} → {money(chart.at(-1)!.newPrice)}</figcaption>
          </figure>}
          <ol className="timeline">
            {listing.events.map((event) => <li key={event.id}>
              <strong>{eventLabels[event.kind]}</strong>
              <time dateTime={event.occurredAt.toISOString()}>{madridDate.format(event.occurredAt)}</time>
              {event.newPrice !== null && <span>{event.oldPrice !== null && `${money(event.oldPrice)} → `}{money(event.newPrice)}</span>}
            </li>)}
          </ol>
        </section>
      </div>
    </div>
  </Shell>;
}
