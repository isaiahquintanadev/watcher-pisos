import nodemailer from "nodemailer";
import { getPropertyTypeLabel, inferPropertyType } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

type NotificationListing = {
  id: string;
  title: string;
  url: string;
  source: string;
  zoneName: string;
  price: number | null;
  area: number | null;
  rooms: number | null;
  propertyType: string | null;
};

export async function sendNewListingsEmail(
  destination: string,
  listings: NotificationListing[],
) {
  const transporter = createTransporter();

  if (!transporter) {
    throw new Error("Falta configuracion SMTP en .env.");
  }

  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    to: destination,
    subject: buildSubject(listings.length),
    text: buildTextBody(listings),
    html: buildHtmlBody(listings),
  });
}

export async function notifyNewListings(createdListingIds: string[]) {
  if (createdListingIds.length === 0) {
    return 0;
  }

  const settings = await prisma.searchSettings.findUnique({
    where: { id: "default" },
    select: { notificationEmail: true, notificationTypes: true },
  });

  const destination = settings?.notificationEmail?.trim();
  const notificationTypes = settings?.notificationTypes ?? [];

  if (!destination || notificationTypes.length === 0) {
    return 0;
  }

  const listings = await prisma.listing.findMany({
    where: {
      id: { in: createdListingIds },
      notifiedAt: null,
      status: "ACTIVE",
    },
    orderBy: { firstSeenAt: "desc" },
    select: {
      id: true,
      title: true,
      url: true,
      source: true,
      zoneName: true,
      price: true,
      area: true,
      rooms: true,
      propertyType: true,
    },
  });

  const matchingListings = listings.filter((listing) =>
    notificationTypes.includes(listing.propertyType ?? inferPropertyType(listing.title)),
  );

  if (matchingListings.length === 0) {
    return 0;
  }

  try {
    await sendNewListingsEmail(destination, matchingListings);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Falta configuracion SMTP en .env."
    ) {
      console.warn("No se enviaron notificaciones: falta configuracion SMTP.");
      return 0;
    }

    throw error;
  }

  await prisma.listing.updateMany({
    where: { id: { in: matchingListings.map((listing) => listing.id) } },
    data: { notifiedAt: new Date() },
  });

  return matchingListings.length;
}

export async function sendTestEmail(destination: string) {
  const transporter = createTransporter();

  if (!transporter) {
    throw new Error("Falta configuracion SMTP en .env.");
  }

  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    to: destination,
    subject: "watcher-pisos: prueba de avisos",
    text: [
      "Esto es una prueba de avisos de watcher-pisos.",
      "",
      "Si has recibido este correo, SMTP esta configurado correctamente.",
    ].join("\n"),
    html: `
      <div style="font-family: Arial, sans-serif; color: #2b2118;">
        <h1 style="font-size: 20px;">Prueba de avisos</h1>
        <p>Esto es una prueba de avisos de watcher-pisos.</p>
        <p>Si has recibido este correo, SMTP esta configurado correctamente.</p>
      </div>`,
  });
}

function createTransporter() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD ?? process.env.SMTP_PASS;
  const port = Number.parseInt(process.env.SMTP_PORT ?? "", 10);

  if (!host || !user || !pass || !Number.isFinite(port)) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user,
      pass,
    },
  });
}

function buildSubject(count: number) {
  return count === 1
    ? "watcher-pisos: 1 anuncio nuevo"
    : `watcher-pisos: ${count} anuncios nuevos`;
}

function buildTextBody(listings: NotificationListing[]) {
  return listings
    .map((listing) =>
      [
        listing.title,
        `Tipo: ${getPropertyTypeLabel(listing.propertyType ?? inferPropertyType(listing.title))}`,
        `Zona: ${listing.zoneName}`,
        `Fuente: ${listing.source}`,
        `Precio: ${formatNumber(listing.price, " EUR")}`,
        `Superficie: ${formatNumber(listing.area, " m2")}`,
        `Habitaciones: ${formatNumber(listing.rooms)}`,
        listing.url,
      ].join("\n"),
    )
    .join("\n\n---\n\n");
}

function buildHtmlBody(listings: NotificationListing[]) {
  const items = listings
    .map(
      (listing) => `
        <li style="margin-bottom: 18px;">
          <p style="margin: 0 0 6px; font-weight: 700;">
            <a href="${escapeHtml(listing.url)}">${escapeHtml(listing.title)}</a>
          </p>
          <p style="margin: 0; color: #6f6255;">
            ${escapeHtml(getPropertyTypeLabel(listing.propertyType ?? inferPropertyType(listing.title)))} ·
            ${escapeHtml(listing.zoneName)} ·
            ${escapeHtml(listing.source)}
          </p>
          <p style="margin: 4px 0 0; color: #2b2118;">
            ${escapeHtml(formatNumber(listing.price, " EUR"))} ·
            ${escapeHtml(formatNumber(listing.area, " m2"))} ·
            ${escapeHtml(formatNumber(listing.rooms, " hab."))}
          </p>
        </li>`,
    )
    .join("");

  return `
    <div style="font-family: Arial, sans-serif; color: #2b2118;">
      <h1 style="font-size: 20px;">Anuncios nuevos</h1>
      <ul style="padding-left: 20px;">${items}</ul>
    </div>`;
}

function formatNumber(value: number | null, suffix = "") {
  if (value === null) {
    return "-";
  }

  return `${new Intl.NumberFormat("es-ES").format(value)}${suffix}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
