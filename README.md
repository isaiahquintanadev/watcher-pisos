# Watcher Pisos

Aplicación privada para seguir anuncios de inmobiliarias locales. Next.js sirve el catálogo en tarjetas y las áreas personales. PostgreSQL conserva el catálogo compartido, los cambios y la cola. Hay un proceso de rastreo y otro de notificaciones. Cloudflare Access autentica, y la aplicación valida la firma, el emisor y la audiencia del token antes de resolver el usuario y el rol.

## Desarrollo

```bash
docker compose -f docker-compose.yml -f compose.dev.yml up -d db
npm ci
npm run db:deploy
npm run db:bootstrap
npm run dev -- --hostname 127.0.0.1
npm run worker:scan -- onena
```

Copia `.env.example` a `.env`. En local, usa `DATABASE_URL` con `localhost` y configura `WATCHER_DEV_USER` con la cuenta local que quieras probar. Esta identidad es exclusiva de `next dev`. Usa un PostgreSQL aislado para verificación. `npm run lint`, `npm run typecheck` y `npm run build` verifican el proyecto.

`npm test` comprueba la validación de Access, robots y Web Push. Para ejecutar también las pruebas de persistencia y cola, configura `WATCHER_TEST_DATABASE=isolated` y apunta `DATABASE_URL` a una base de pruebas ya migrada en los puertos locales 5544, 5545 o 5546.

## Producción

El túnel apunta a `http://localhost:3000`. La web queda publicada en `127.0.0.1` y PostgreSQL se comunica por la red de Compose. Mantén en Access una aplicación para `pisos.isaiahhub.com` y una política que autorice las cuentas esperadas.

- `APP_URL`, `CF_ACCESS_ISSUER` y `CF_ACCESS_AUDIENCE` identifican la URL pública y la aplicación de Access.
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` y `WATCHER_CONTAINER_DATABASE_URL` configuran la base de datos. En Compose usa el host `db`; codifica los caracteres especiales de la contraseña en la URL.
- `WATCHER_ADMIN_EMAIL` identifica al administrador inicial. La inicialización copia una sola vez los estados, apuntes, preferencias y destino SMTP anteriores. Los intentos posteriores de inicializar conservan los cambios de las cuentas.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` y `SMTP_FROM` configuran el proveedor existente.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` configuran Web Push. Las claves deben conservarse al actualizar. Puedes generar el par con `npx web-push generate-vapid-keys`.
- `WATCHER_VERSION` etiqueta la imagen desplegada. Mantén `.env` fuera del repositorio y con permisos de archivo 0600.

En una actualización, conserva el proyecto y volumen Compose existentes. Guarda un backup validado y etiqueta las imágenes de la versión anterior para que se puedan recuperar. Construye antes de detener el rastreador anterior.

```bash
bash ops/backup.sh
docker compose build web
docker compose stop worker notifier
docker compose up -d db
docker compose run --rm --no-deps web npm run db:deploy
docker compose run --rm --no-deps web npm run db:bootstrap
docker compose up -d
bash ops/install-cron.sh
curl -fsS http://127.0.0.1:3000/api/salud
```

Usa la URL pública para comprobar el acceso. El origen directo debe rechazar las consultas de datos sin un token válido. Las migraciones de esta versión son aditivas. Si necesitas volver atrás, conserva la base intacta y detén los procesos nuevos. Recupera las imágenes etiquetadas con una configuración que siga limitando la web a localhost y conserve el volumen. Las acciones personales de esta versión se conservan en su tabla aunque una interfaz anterior solo lea los campos originales.

## Uso y administración

Autoriza previamente el correo de la persona en Cloudflare Access. Añade ese mismo correo en Administración → Usuarios y roles. La persona puede abrir `https://pisos.isaiahhub.com`, autenticarse y configurar sus zonas, tipos, agencias, precios y avisos en Ajustes. Para instalar en iPhone, usa Safari → Compartir → Añadir a pantalla de inicio. En Android o escritorio, usa la opción Instalar del navegador cuando esté disponible. Después abre la app instalada y activa los avisos en ese dispositivo.

Administración muestra cobertura, errores, próxima ejecución, últimas copias, recursos y cola. Configura los minutos y pausas por agencia. Una comprobación manual entra en el planificador y respeta las esperas vigentes. Se procesan hasta 2 agencias a la vez por defecto y una petición por agencia. Se aplican robots.txt, Crawl-Delay, Retry-After, límites de tiempo y tamaño, y backoff. Las retiradas inferidas requieren un índice con cobertura conocida, tres comprobaciones completas y al menos un día de ausencia. Las primeras comprobaciones completas establecen la línea de base sin avisos históricos.

Irizar se consulta por municipio cada 60 minutos. Su pausa publicada de 240 segundos se aplica entre peticiones y su ventana de comprobación permite completar la paginación.

Las preferencias de novedades y avisos se comparten. Los avisos salen de la cola por agencia, con hasta seis intentos y caducidad a las 36 horas. El correo usa SMTP, y push exige consentimiento por dispositivo. Las suscripciones rechazadas como caducadas se eliminan. La PWA consulta los datos privados siempre por red.

## Mantenimiento y restauración

`bash ops/install-cron.sh` instala tareas del usuario de despliegue. Cron comprueba la salud cada cinco minutos y crea una copia comprimida diaria a las 03:20 del equipo. Las copias viven en `.watcher-state/backups` con acceso restringido. Se validan leyendo el catálogo y el contenido del archivo de restauración. Se conservan las 3 más recientes que quepan en 1 GB, con prioridad para la última válida. Una copia que supera 1 GB se descarta y se registra para alertar. La temporal se acota, se escribe en el mismo sistema de archivos y se limpia si queda abandonada 24 horas.

- Logs Docker hasta 10 MB por archivo y tres archivos por contenedor.
- Registros de rastreo y notificaciones durante 15 días. Errores durante 30 días.
- Los anuncios activos y sus datos se conservan. Las retiradas confirmadas aparecen en **No disponibles** con la fecha de confirmación. Para retiradas anteriores al registro de eventos se muestra la última comprobación guardada.
- El mantenimiento elimina una retirada al cabo de 90 días cuando una comprobación completa, realizada desde el vencimiento del plazo, sigue confirmando la ausencia y es el último resultado de la agencia. Los rastreos parciales, los errores de red o TLS y las agencias desactivadas aplazan la eliminación. La purga elimina los apuntes, guardados y eventos del anuncio.
- Si reaparece la misma referencia antes de la purga, se recupera su ficha con los apuntes, guardados e historial. Vuelve a estar pendiente de revisar y genera un aviso de republicación según las preferencias. Una nueva retirada inicia otros 90 días.
- Umbral de aviso al 80 % o por debajo de 5 GiB libres. Al 90 % o por debajo de 2 GiB se pausan los rastreos. Se omiten copias si el espacio de trabajo es insuficiente.
- Hasta tres reinicios controlados por servicio en 24 horas, con 30 minutos de separación. Docker y el túnel arrancan con el sistema.
- Las alertas agrupan incidencias persistentes sin informes diarios. El apagado o la pérdida de conectividad requieren supervisión externa si se quiere detectar desde fuera.
- La limpieza semanal conserva la imagen desplegada y dos anteriores del proyecto. Los volúmenes quedan excluidos.

Para comprobar una copia, ejecuta `bash ops/restore-check.sh .watcher-state/backups/FECHA.dump`. El script restaura en un PostgreSQL aislado sin red. Para una recuperación, restaura primero en un volumen independiente, comprueba los datos y prepara la URL y el volumen de destino antes del cambio. La copia local protege frente a fallos lógicos, pero comparte el disco del miniPC. La recuperación de ese disco requiere una copia externa propia.

Aplica parches de seguridad del sistema mediante la política del miniPC y actualiza las imágenes tras una prueba controlada. Las tareas de Watcher Pisos no modifican servicios ajenos ni reinician el equipo.
