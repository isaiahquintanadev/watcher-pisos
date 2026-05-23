# AGENTS.md

## Idioma de trabajo

El idioma principal del proyecto es el español.

Todas las explicaciones, resúmenes de cambios, documentación interna y comentarios generales deben escribirse en español, salvo que el código, librerías, APIs o convenciones técnicas requieran inglés.

---

## Identidad del proyecto

Nombre del repositorio: `watcher-pisos`.

`watcher-pisos` es una aplicación self-hosted para monitorizar anuncios inmobiliarios publicados por inmobiliarias locales en zonas configuradas por el usuario.

El objetivo principal es detectar rápidamente nuevos pisos interesantes, almacenarlos en una base de datos, evaluar si son oportunidades y avisar más adelante por un canal de notificación configurable.

---

## Prioridad actual

La prioridad inmediata es que `npm run worker:scan` pueda ejecutarse periódicamente y encontrar anuncios nuevos en inmobiliarias locales sin intervención manual.

Las primeras fuentes objetivo son:

- `https://www.lacasa.net/`
- `https://www.inmobiliariaonena.com/`
- `https://casalist.es/`
- `https://inmobiliariaelkano.com/`

El orden de trabajo actual es:

1. Implementar conectores automáticos para inmobiliarias locales.
2. Extraer título, precio, zona, enlace, fecha, superficie, habitaciones e imagen principal cuando sea posible.
3. Insertar o actualizar anuncios en la base de datos usando el modelo `Listing`.
4. Evitar duplicados usando identificadores estables por fuente/anuncio.
5. Guardar cambios relevantes para detectar bajadas de precio y desapariciones.
6. Añadir scoring mínimo.
7. Añadir notificaciones después, cuando la ingesta sea fiable.

Gmail queda fuera del alcance actual. No implementar lectura de Gmail ni depender de alertas por correo para la ingesta inicial.

Idealista directo queda como experimental/manual. No intentar saltarse `403`, captchas ni protecciones anti-bot.

---

## Objetivo funcional

La aplicación debe:

- Consultar periódicamente webs de inmobiliarias locales.
- Buscar anuncios en zonas configuradas por el usuario.
- Guardar todos los anuncios encontrados en base de datos.
- Actualizar los anuncios ya existentes si cambian sus datos.
- Marcar como no disponibles los anuncios que ya no aparezcan publicados.
- Evaluar cada anuncio con una lógica configurable.
- Preparar el sistema para enviar notificaciones más adelante cuando un piso cumpla las condiciones definidas como buena oportunidad.

---

## Stack elegido

Usar preferiblemente:

- Next.js App Router.
- TypeScript.
- TailwindCSS.
- PostgreSQL.
- Prisma.
- Docker.
- Jobs periódicos mediante worker o cron.

Evitar de inicio soluciones más complejas como Kubernetes, Redis, colas dedicadas o microservicios separados si no hacen falta.

### Prisma

El proyecto usa Prisma 7.

Reglas importantes:

- La URL de conexión se configura en `prisma.config.ts`, no dentro del bloque `datasource` del schema.
- El schema mantiene `datasource db { provider = "postgresql" }`.
- El cliente se genera con `provider = "prisma-client"` en `generated/prisma`.
- Para PostgreSQL, Prisma Client debe instanciarse con `@prisma/adapter-pg` y `pg`.
- Importar Prisma Client desde `generated/prisma/client`, no desde `@prisma/client`.
- Ejecutar `npm run db:generate` después de cambios en `prisma/schema.prisma`.

---

## Arquitectura deseada

El proyecto debe ser simple, mantenible y ampliable.

Separar claramente:

- Conectores por inmobiliaria.
- Normalización de anuncios.
- Persistencia en base de datos.
- Lógica de puntuación/scoring.
- Sistema de notificaciones futuro.
- Dashboard web.

Estructura esperada:

```txt
watcher-pisos
├─ app
├─ prisma
├─ worker
│  └─ sources
├─ lib
├─ docker-compose.yml
└─ Dockerfile
```

No crear un monorepo con `apps/*` y `packages/*` hasta que el proyecto lo necesite de verdad.

---

## Scraping prudente

La monitorización de inmobiliarias locales debe ser sencilla y respetuosa:

- HTML público.
- Sitemaps públicos.
- Páginas de listados o últimos inmuebles.
- Sin login.
- Sin bypass de protecciones.
- Sin automatizaciones agresivas.
- Respetar `robots.txt`.
- Respetar `Crawl-Delay` cuando exista.
- Pocas peticiones por ejecución.
- Logs claros de cada ejecución.

Si una web cambia, bloquea o dificulta el acceso, el conector debe fallar con un error claro y no insistir de forma agresiva.

---

## Fuentes de datos

La aplicación debe soportar distintas estrategias de obtención de anuncios:

- Webs de inmobiliarias locales.
- Sitemaps.
- Feeds públicos si existen.
- HTML público de portales inmobiliarios cuando sea prudente y automático.
- Importadores manuales de HTML solo para depuración o validación.
- Futuras APIs oficiales si existen.

Cada fuente debe implementarse como un conector independiente.

---

## Zonas iniciales de interés

Las zonas principales son:

- Astrabudua.
- Zonas muy próximas a Astrabudua.
- Parte de Leioa más cercana a Astrabudua.
- Erandio, solo si la oferta es muy buena.
- Leioa, solo si la oferta es muy buena.

La aplicación debe estar preparada para añadir, quitar o modificar zonas fácilmente.

---

## Criterios de oportunidad

La lógica de detección debe ser sencilla y configurable.

Ejemplos de criterios:

- Precio máximo.
- Precio por metro cuadrado.
- Zona.
- Número de habitaciones.
- Superficie.
- Publicado recientemente.
- Bajada de precio.
- Comparación con precios medios de la zona.
- Palabras clave positivas o negativas en el título/descripción.

No hardcodear criterios importantes si pueden estar en configuración o base de datos.

---

## Dashboard

El dashboard debe permitir ver:

- Todos los anuncios encontrados.
- Nuevos anuncios.
- Anuncios destacados como oportunidad.
- Anuncios no disponibles.
- Fuente del anuncio.
- Zona.
- Precio.
- Superficie.
- €/m².
- Fecha de detección.
- Fecha de última comprobación.
- Enlace original.

Diseño sencillo, moderno, claro, profesional y responsive.

La estética elegida para el frontend es una paleta clara de tonos madera/blanco:

- Fondo blanco roto cálido.
- Tarjetas casi blancas.
- Texto marrón oscuro.
- Acentos nogal/madera.
- Bordes lino o madera clara.

Evitar modo oscuro como estilo principal.

---

## Entorno local y despliegue

En desarrollo local:

```bash
docker compose up -d db
npm run dev
```

La URL de base de datos local debe ser:

```env
DATABASE_URL=postgresql://watcher:watcher@localhost:5432/watcher_pisos
```

En producción en el miniPC Debian:

```bash
docker compose up -d --build
```

El servicio debe conectar a PostgreSQL usando el host `db`, no `localhost`:

```env
DATABASE_URL=postgresql://watcher:watcher@db:5432/watcher_pisos
```

No apuntar desarrollo local a la base de datos real del miniPC salvo prueba puntual y explícita.

El dashboard se publicará bajo un subdominio de `isaiahhub.com`, por ejemplo `pisos.isaiahhub.com`.

---

## Buenas prácticas

- Priorizar código simple y claro.
- Evitar sobreingeniería.
- No mezclar scraping con lógica de negocio.
- No duplicar anuncios si ya existen en base de datos.
- Usar identificadores estables por fuente/anuncio cuando sea posible.
- Registrar errores de scraping.
- Añadir logs útiles para saber qué ha encontrado cada ejecución.
- Mantener las variables sensibles en `.env`.
- Mantener `.env.example` versionado.
- Mantener `.env` fuera de git.

---

## Deduplicación

Un mismo piso puede aparecer en distintas webs.

El sistema debe intentar detectar duplicados usando combinaciones de:

- Dirección aproximada.
- Precio.
- Metros.
- Imágenes.
- Texto similar.
- Coordenadas si existen.

Los anuncios relacionados deben poder agruparse internamente en el futuro.

---

## Histórico de precios

El sistema debe guardar cambios históricos relevantes:

- Bajadas de precio.
- Subidas.
- Cambios de descripción.
- Cambios de estado.
- Desaparición del anuncio.

Esto permitirá detectar oportunidades reales y pisos rebajados recientemente.
