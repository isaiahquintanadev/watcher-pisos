type CatalogLayout = {
  cards: string;
  link: string;
  title?: string;
  location?: string;
  description?: string;
  price?: string;
  area?: string;
  rooms?: string;
  image?: string;
  idElement?: string;
  availability?: string;
  recentBadge?: string;
  reference?: string;
  id?: RegExp;
  empty?: string;
  emptyText?: RegExp;
  pagination?: string;
};

const inmogesco: CatalogLayout = {
  cards: ".property",
  link: 'a[href*="/inmueble/"]:has(.title), .title a[href*="/inmueble/"], a[href*="/inmueble/"]',
  title: ".title",
  location: ".location",
  price: ".price",
  area: ".area",
  id: /-(\d+)\/?$/,
  pagination: 'a[href*="/page-"]',
};

const inmotek: CatalogLayout = {
  cards: "#results_list .card-data", link: 'a[href*="/propiedad/"]',
  title: ".title-text-card-search", location: ".address-text-card-search", description: ".desc-text-card-search-list",
  price: ".price-text-card-search", area: '[class*="features1-text-card"], [class*="features2-text-card"]',
  rooms: '[class*="features1-text-card"], [class*="features2-text-card"]',
  image: ".carousel-item.active img, img", id: /\/propiedad\/([^/]+)\/?$/,
  empty: "#results_list", emptyText: /(?:no (?:hay|se (?:han encontrado|encontraron)) (?:ning[uú]n )?(?:inmuebles?|propiedades|resultados)|sin resultados)/i,
  pagination: 'a[href*="/es/buscador?"][href*="page="]:not([href$="page=1"]):not([href*="page=1&"])',
};

function inmotekCatalog(key: string, name: string, origin: string, cities: string[]): AgencyCatalog {
  const search = new URL("/es/buscador", origin);
  for (const city of cities) search.searchParams.append("s_locations[]", city);
  return { key, name, listingUrl: search.href, scanIntervalMinutes: 60, crawlDelaySeconds: 240, layout: inmotek };
}

export type AgencyCatalog = {
  key: string;
  name: string;
  listingUrl: string;
  extraUrls?: string[];
  scanIntervalMinutes: number;
  crawlDelaySeconds: number;
  layout: CatalogLayout;
};

export const agencyCatalogs: AgencyCatalog[] = [
  {
    key: "quorum", name: "Quorum", listingUrl: "https://inmobiliariaquorum.com/viviendas-venta/Margen_Derecha/",
    scanIntervalMinutes: 20, crawlDelaySeconds: 5,
    layout: {
      cards: ".ficha-prop", link: "a.linkall", title: ".nombre-prop", location: ".ubica-prop",
      price: ".ficha-prop-precio", area: ".wrapdetalles_inmo", rooms: ".wrapdetalles_inmo",
      id: /\/r_(\d+)\//, pagination: 'a[href^="?pag="]:not([href="?pag=1"])',
    },
  },
  {
    key: "getxoxxi", name: "Inmobiliaria Getxo XXI", listingUrl: "https://www.inmogetxo.com/inmuebles/",
    scanIntervalMinutes: 20, crawlDelaySeconds: 5, layout: inmogesco,
  },
  {
    key: "artea", name: "Artea Inmobiliaria", listingUrl: "https://arteainmobiliaria.com/buscador-inmuebles/",
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: ".lista-inmuebles .grid-item", link: "h2 a", title: "h2", price: ".precio-actual",
      reference: '[class*="elementor-icon-list-text"]', pagination: 'a[href*="/buscador-inmuebles/page/"]',
    },
  },
  {
    key: "ic2", name: "IC2 Gestión Inmobiliaria", listingUrl: "https://www.ic2gestioninmobiliaria.com/buscar.php?po=po_Leioa",
    extraUrls: ["Erandio", "Astrabudua"].map((city) => `https://www.ic2gestioninmobiliaria.com/buscar.php?po=po_${city}`),
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: ".listado5_contendor_inmueble", link: "a.listado5_contendor_inmueble_datos",
      title: ".listado5_contendor_inmueble_datos_titulo", description: ".listado5_contendor_inmueble_datos_descripcion",
      id: /-(\d+)$/, empty: "#listado5_contenedor_listado > .row", emptyText: /^$/,
      pagination: 'a[href*="&pag="]:not([href$="&pag=1"])',
    },
  },
  {
    key: "igb", name: "Inmobiliaria Gran Bilbao", listingUrl: "https://igb.eus/inmuebles/",
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: ".sl-item.property-list", link: "a.view-detail", title: ".title", location: ".address",
      price: ".price", rooms: ".property-info", pagination: 'a[href*="/page/"], a[href*="paged="]',
      idElement: '[id^="heartbtn"]', id: /heartbtn(\d+)/,
    },
  },
  {
    key: "donpiso-getxo", name: "Donpiso Getxo", listingUrl: "https://www.donpiso.com/venta-casas-y-pisos/bizkaia-leioa/listado?dele=633",
    extraUrls: ["https://www.donpiso.com/venta-casas-y-pisos/bizkaia-erandio/listado?dele=633"],
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: "article.item", link: 'a[href*="/pisos-y-casas/"]', title: ".item__title",
      location: ".item__zone", price: ".item__price", description: ".item__excerpt",
      image: "img.gallery__image", id: /\/pisos-y-casas\/(\d+)/,
      pagination: 'a[href*="/pagina-"]',
    },
  },
  {
    key: "ordunte", name: "Ordunte", listingUrl: "https://www.ordunte.com/inmuebles?Provincia=Vizcaya&Municipio%5B%5D=leioa",
    extraUrls: ["https://www.ordunte.com/inmuebles?Provincia=Vizcaya&Municipio%5B%5D=erandio"],
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: "article.inmueble_card", link: ".inmueble_card_a", location: "address",
      price: ".data_listado_precio", id: /-(\d+)$/,
      pagination: 'a[href*="pagina="]:not([href*="pagina=0#"])',
      empty: "#listadoInmuebles", emptyText: /inmuebles encontrados:\s*0\b/i,
    },
  },
  {
    key: "riello", name: "Riello Inmobiliaria", listingUrl: "https://rielloinmobiliaria.com/ads/venta/inmueble/",
    extraUrls: ["https://rielloinmobiliaria.com/ads/alquiler/inmueble/"],
    scanIntervalMinutes: 20, crawlDelaySeconds: 5,
    layout: {
      cards: "section.inmueble:not(.minifichamapa):has(.info-results)", link: 'a[href*="/ad/"]',
      title: ".info-results h1", price: ".price", id: /\/ad\/(\d+)/,
      empty: ".content", pagination: ".pagination a[href], .paginacion a[href]",
    },
  },
  {
    key: "barakaldo-berria", name: "Barakaldo Berria", listingUrl: "https://inmobiliariabarakaldo.com/inmuebles-venta-y-alquiler-en-barakaldo-y-alredededores",
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: 'app-propiedades .grid > div:has(a[href^="/inmueble/"])', link: 'a[href^="/inmueble/"]',
      title: "h2", location: ".p-4 p:first-of-type", price: ".p-4 p:nth-of-type(2)", id: /\/(\d+)$/,
    },
  },
  {
    key: "esparta", name: "Esparta Inmobiliaria", listingUrl: "https://www.espartainmobiliaria.com/pisos-en-venta-en-erandio-24-1-03497.html",
    extraUrls: [
      "fincas-rusticas-en-venta-en-erandio-9-1-03497", "locales-comerciales-en-venta-en-leioa-10-1-03524",
      "locales-comerciales-en-venta-en-erandio-10-1-03497", "naves-en-venta-en-erandio-14-1-03497",
      "oficinas-en-venta-en-leioa-28-1-03524", "oficinas-en-venta-en-erandio-28-1-03497",
      "oficinas-en-alquiler-en-erandio-28-2-03497", "oficinas-en-alquiler-en-leioa-28-2-03524",
    ].map((path) => `https://www.espartainmobiliaria.com/${path}.html`),
    scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: {
      cards: '.venta:has(h4.subTitulo a), .alquiler:has(h4.subTitulo a)', link: "h4.subTitulo a",
      title: "h4.subTitulo", id: /-es(\d+)\.html$/, pagination: 'a[href*="&i="]:not([href*="&i=0&"])',
    },
  },
  {
    key: "clausen", name: "Inmobiliaria Clausen", listingUrl: "https://www.inmobiliariaclausen.com/catalogo-de-completo-con-buscador/",
    scanIntervalMinutes: 60, crawlDelaySeconds: 5,
    layout: {
      cards: ".template-property-grid .property-grids", link: "a.teaser-hover",
      title: ".property-location-address", location: ".property-location-country .location-items",
      description: ".post-excerpt", area: ".property-buildingsize-size", reference: ".post-excerpt",
      price: ".property-element-price", idElement: '[id^="property-"]', id: /property-(\d+)/,
      pagination: ".pagination a.next[href], a[rel='next'][href]",
    },
  },
  {
    key: "engel-voelkers", name: "Engel & Völkers Bilbao", listingUrl: "https://www.engelvoelkers.com/es/es/inmuebles/res/compra/inmobiliario/pais-vasco",
    scanIntervalMinutes: 60, crawlDelaySeconds: 5,
    layout: {
      cards: 'article:has(a[href*="/exposes/"])', link: 'a[href*="/exposes/"]',
      title: "h2", location: 'p[data-testid="result-card_location"], p[class*="_location_"]',
      price: 'p[data-testid="result-card_price"], p[class*="_price_"]',
      availability: '[data-testid$="badge_Vendido"], [data-testid$="badge_Alquilado"]',
      recentBadge: '[data-testid$="badge_Nuevo"]',
      area: 'ul[class*="_attributes_"]', rooms: 'ul[class*="_attributes_"]', id: /\/exposes\/([a-f0-9-]+)$/,
    },
  },
  {
    key: "bizkaia-inmo", name: "Inmobiliaria Bizkaia", listingUrl: "https://inmobiliariabizkaia.com/inmuebles/",
    scanIntervalMinutes: 20, crawlDelaySeconds: 5,
    layout: {
      cards: ".inmueble-card", link: "a.inmueble-card-link", title: ".inmueble-card-titulo",
      location: ".inmueble-card-meta span:nth-child(3)", reference: ".referencia", price: ".precio",
      area: ".icono-item:first-child .valor", rooms: ".icono-item:nth-child(2) .valor",
    },
  },
  {
    key: "infogestion", name: "Infogestión Inmobiliaria", listingUrl: "https://www.infogestioninmobiliaria.com/rss",
    scanIntervalMinutes: 30, crawlDelaySeconds: 6,
    layout: { cards: "channel > item", link: "link", title: "title", location: "title", description: "description", image: "media\\:content" },
  },
  inmotekCatalog("amuriza", "Amuriza / Margen Derecha", "https://www.amurizainmobiliaria.es/", ["l7524", "l7553"]),
  inmotekCatalog("etxelan", "Etxelan", "https://www.inmobiliariaetxelan.com/", ["l14193"]),
  inmotekCatalog("elbotxo", "Inmobiliaria El Botxo", "https://www.inmobiliariaelbotxo.com/", ["l7524"]),
  {
    key: "aixerrota", name: "Aixerrota Servicios Inmobiliarios",
    listingUrl: "https://www.aixerrotainmobiliaria.com/es/buscador?province=48&location=7553",
    scanIntervalMinutes: 60, crawlDelaySeconds: 240,
    layout: {
      ...inmotek, cards: "#list_properties_search_type_4 .card-data",
      empty: "#list_properties_search_type_4", emptyText: /^$/,
      pagination: '.inmotek-pagination-bar a[href*="page="]:not([href$="page=1"]):not([href*="page=1&"])',
    },
  },
];
