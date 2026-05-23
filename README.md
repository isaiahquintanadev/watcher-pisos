# watcher-pisos

Aplicación self-hosted para monitorizar anuncios de inmobiliarias locales, guardarlos en PostgreSQL y detectar oportunidades.

## Prioridad actual

El flujo principal se centra en scraping prudente de inmobiliarias locales:

- `https://www.lacasa.net/`
- `https://www.inmobiliariaonena.com/`
- `https://casalist.es/`
- `https://inmobiliariaelkano.com/`

Gmail queda fuera del alcance actual. Idealista directo se mantiene solo como experimental/manual.

## Desarrollo local

```bash
docker-compose up -d db
npm run db:migrate
npm run dev
```

La base de datos local usa:

```env
DATABASE_URL=postgresql://watcher:watcher@localhost:5432/watcher_pisos
```

## Worker

Una pasada manual:

```bash
npm run worker:scan
```

Worker periodico:

```bash
npm run worker:loop
```

La frecuencia se configura desde `/configuracion` en minutos. Para pruebas se puede usar `1`; en produccion conviene subirlo para reducir carga y peticiones.

En desarrollo, `npm run dev` tambien arranca un scheduler interno dentro del servidor web. Se activa al cargar la app y usa el mismo intervalo configurado en `/configuracion`.

Para desactivarlo:

```env
WEB_SCHEDULER_ENABLED=false
```

Las fuentes locales iniciales se configuran con:

```env
LOCAL_REAL_ESTATE_SOURCES=lacasa,onena,casalist,elkano
```

## Scraping prudente

- Usar HTML público, sitemaps o páginas de últimos inmuebles.
- No usar login.
- No saltarse protecciones.
- Respetar `robots.txt`.
- Respetar `Crawl-Delay` cuando exista.
- Hacer pocas peticiones por ejecución.
