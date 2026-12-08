# Perfil público en el directorio

Los perfiles que los pacientes ven en el sitio público de Wattalis se crean, editan, publican y retiran **solo desde esta aplicación**. El sitio público no tiene usuarios ni base de datos: lee los perfiles publicados con una API de solo lectura y los muestra.

---

## 1. Decisiones

| Tema | Decisión |
| --- | --- |
| Planes | El perfil público se incluye en **todos los planes** (función `directory.profile`, editable en `/admin/suscripciones`). Con la facturación desactivada (producción hoy) no se restringe nada. |
| Quién publica | **Administración** edita todo, publica y retira. **El propio profesional** (cuenta vinculada) edita su biografía, formación, trayectoria, idiomas y retrato, y **puede publicar o retirar su perfil**. **Recepción** no tiene acceso. |
| Fotos | **Amazon S3** (bucket privado) + **CloudFront** como único origen https (`WATTALIS_MEDIA_URL`). |
| Retrato | **Obligatorio** para publicar. |
| Sedes | Se crean **dentro** de la organización (Perfil público → Sedes). No afectan la agenda. |
| Horario de atención | Es informativo, por sede y por perfil. Se puede **proponer** desde el horario de agenda y después se edita aparte. |
| Profesional desactivado | Su perfil deja de salir en la API, aunque siga publicado (**pendiente de confirmar**). |

## 2. Pantallas

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `/perfil-publico` | Administración | Lista de profesionales con el estado de su perfil (borrador, publicado, retirado) y si tiene cambios sin publicar. El profesional entra directo a su perfil. |
| `/perfil-publico/[profesional]` | Administración o el propio profesional | Publicación, retrato, datos del perfil, sedes, servicios y horario de atención. |
| `/perfil-publico/vista-previa/[perfil]` | Igual | Vista previa con los **mismos datos que entregará la API**, más el JSON exacto. |
| `/perfil-publico/sedes` | Administración | Sedes de la organización: dirección, contacto, accesibilidad, mapa con pin arrastrable (OpenStreetMap) y hasta 8 fotos por sede. |

## 3. Publicación

- **Borrador** (`draft`): se crea al pulsar «Crear perfil público». Nada sale al directorio.
- **Publicar**: la base arma una **foto fija** (`published_snapshot`) con el formato exacto del contrato y solo con lo aprobado. Lo que se edite después, incluidos los datos de una sede o el precio de un servicio, queda como borrador hasta volver a publicar. La pantalla avisa cuando hay «cambios sin publicar».
- **Retirar** (`withdrawn`): borra la foto fija. El perfil sale de la API en la siguiente solicitud y sus fotos se quitan del origen de medios.
- **Requisitos para publicar**: nombre y apellidos públicos, un tipo de profesional con área (no «Otro»), el profesional activo, el retrato y al menos una sede.
- **Slug**: se genera al crear el perfil (`ana-lucia-rios-peralta`, sin tratamientos como «Dra.»). Es único. Administración puede cambiarlo **solo antes de la primera publicación**; cambiar el nombre nunca lo cambia.
- Los campos opcionales vacíos o no aprobados **se omiten**: nunca se envían como `null`. Publicar el precio de cada servicio es opcional. Cada sede tiene su interruptor «Mostrar horario».
- Publicar la cédula no activa ningún distintivo. No hay calificaciones ni reseñas.

## 4. Permisos (en la base de datos)

La regla real vive en PostgreSQL. La interfaz solo oculta lo que no corresponde.

| | Administración | Profesional (su perfil) | Recepción |
| --- | --- | --- | --- |
| Ver perfiles | todos los del espacio | el suyo | — |
| Nombre, título, especialidades, resumen, cédula, modalidades, pagos, CFDI, aseguradoras, slug | ✔ | ✘ (`directory_field_forbidden`) | — |
| Biografía, formación, trayectoria, idiomas, retrato | ✔ | ✔ | — |
| Sedes, servicios y horario del perfil | ✔ | solo lectura | — |
| Publicar / retirar | ✔ | ✔ (solo el suyo) | — |
| Sedes y fotos de instalaciones | ✔ | solo lectura | — |

El estado y la foto fija no se pueden escribir directamente (privilegios por columna). Solo cambian con `directory_publish` y `directory_withdraw`, que vuelven a verificar el permiso.

## 5. API de solo lectura

**URL base:** `https://<dominio-de-la-app>/api/public/directory`

```
GET /api/public/directory/professionals          → 200 { "generatedAt": "…Z", "professionals": PublicProfessional[] }
GET /api/public/directory/professionals/{slug}   → 200 PublicProfessional | 404 { "error": "not_found" }
```

- **Autenticación:** `Authorization: Bearer <WATTALIS_DIRECTORY_TOKEN>`. Sin token válido: `401`. El token se compara en tiempo constante. Además, la base solo acepta tokens cuyo SHA-256 esté registrado en `private.directory_api_tokens`, así que ni la clave pública de Supabase permite leer sin token.
- **Encabezados:** `Content-Type: application/json; charset=utf-8`, `Cache-Control: private, max-age=60`, `ETag` y `Vary: Authorization`. Con `If-None-Match` igual responde `304`.
- **Entrega:** solo perfiles en `published`, de profesionales activos y de organizaciones con derecho por su plan, ordenados por `sortName`.
- **Formato:** cada perfil pasa por `toPublicProfessional()` ([`src/features/directory/contract.ts`](../src/features/directory/contract.ts)). Reconstruye cada objeto solo con las claves del contrato, valida formatos y convierte las rutas de las fotos en URLs `https://` del origen de medios.
- **Datos:** `isDemo` siempre es `false`. Fechas en ISO 8601. Horas en `HH:MM` (24 h). Ids públicos estables (`prof_…`, `sede_…`, `srv_…`) derivados con SHA-256, que no revelan los UUID internos.
- `503 { "error": "unavailable" }` si falta configuración (origen de medios o conexión a la base).

```bash
curl -H "Authorization: Bearer $WATTALIS_DIRECTORY_TOKEN" https://<dominio>/api/public/directory/professionals
```

Ejemplo real generado por la prueba de base de datos: [`ejemplo-perfil-publico.json`](ejemplo-perfil-publico.json).

### Generar el token

```bash
npm run directory:token
```

El script imprime:

1. la línea `WATTALIS_DIRECTORY_TOKEN=wdt_…`, que va en **esta app y en el servidor del sitio público** (nunca con `NEXT_PUBLIC_`);
2. el `insert` que registra su hash en la base (SQL Editor de Supabase o `psql`).

Para rotar el token: registra uno nuevo, cambia la variable en ambos lados y revoca el anterior con `update private.directory_api_tokens set revoked_at = now() where token_hash = '…'`.

## 6. Fotos

**Al subir** (acción de servidor, [`src/features/directory/image.ts`](../src/features/directory/image.ts)):

- se aceptan JPG, PNG o WebP de hasta 5 MB, y el formato se detecta por el contenido, no por la extensión;
- se respeta la orientación de la cámara, se reescala a un **ancho máximo de 1600 px** y se vuelve a codificar en WebP **sin metadatos** (EXIF con GPS, XMP, IPTC y perfil de color);
- el **texto alternativo es obligatorio**, igual que la casilla «Confirmo que en las fotos no aparecen pacientes ni personas sin su consentimiento»;
- se guardan el ancho y el alto reales.

**Almacenamiento:**

| Clave en S3 | Qué es | ¿Pública? |
| --- | --- | --- |
| `borradores/<organización>/<token>.webp` | Original procesado | No. La app lo muestra a quien tiene acceso por RLS (`/perfil-publico/foto/[id]`). |
| `publico/p/<prof_…>/<token>.webp` | Retrato publicado | Sí, por CloudFront. |
| `publico/s/<sede_…>/<token>.webp` | Foto de instalaciones publicada | Sí, por CloudFront. |

La copia pública existe **solo mientras alguna foto fija publicada la usa**.

- Al publicar, primero se crean las copias y después se publica. Así nunca se publica una URL rota.
- Al retirar un perfil, borrar una foto o reemplazar el retrato, se borra la copia pública y se **invalida en CloudFront**.
- Borrar una foto también la quita de inmediato de las fotos fijas publicadas.
- El retrato de un perfil publicado se reemplaza, no se quita.
- Si S3 falla, la pantalla ofrece «Sincronizar fotos». La sincronización (`syncPublicMedia`) es idempotente.

### Configurar AWS

1. **Bucket S3 privado** (p. ej. `wattalis-media-prod`) con *Block Public Access* activado.
2. **CloudFront** con el bucket como origen mediante *Origin Access Control* (OAC), dominio alterno `media.wattalis.mx` y certificado de ACM (us-east-1). Política del bucket: solo `s3:GetObject` sobre `arn:aws:s3:::wattalis-media-prod/publico/*` para el principal `cloudfront.amazonaws.com`, con la condición `AWS:SourceArn` = ARN de la distribución. Así, `borradores/` nunca es accesible públicamente.
3. **Credenciales de la app** (usuario o rol de IAM exclusivo):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
         "Resource": ["arn:aws:s3:::wattalis-media-prod/borradores/*", "arn:aws:s3:::wattalis-media-prod/publico/*"] },
       { "Effect": "Allow", "Action": "cloudfront:CreateInvalidation",
         "Resource": "arn:aws:cloudfront::<cuenta>:distribution/<id>" }
     ]
   }
   ```

## 7. Variables de entorno

| Variable | Dónde | Uso |
| --- | --- | --- |
| `WATTALIS_DIRECTORY_TOKEN` | Esta app **y** el servidor del sitio público | Token Bearer de la API. Su hash debe estar en `private.directory_api_tokens`. |
| `WATTALIS_MEDIA_URL` | Esta app **y** el sitio público | Origen https de las fotos, p. ej. `https://media.wattalis.mx` (sin `/` final). En producción debe ser `https://`. |
| `WATTALIS_MEDIA_BUCKET` | Esta app | Bucket S3. Sin él, en producción no se pueden subir fotos ni publicar. |
| `WATTALIS_MEDIA_REGION` | Esta app | Región del bucket (por omisión `AWS_REGION` o `us-east-1`). |
| `WATTALIS_MEDIA_CLOUDFRONT_DISTRIBUTION_ID` | Esta app | Para invalidar la caché al retirar o borrar fotos. Muy recomendable: sin ella, una foto retirada puede seguir en caché hasta 24 h. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Esta app | Credenciales del paso 3, o el rol de la función si el despliegue lo permite. Solo servidor. |

En desarrollo y en el modo de prueba no se necesita ninguna. Las fotos se guardan en memoria y las sirve la propia app en `/medios-demo/...`. El token sí se necesita para probar la API.

Del lado del sitio público se configuran `WATTALIS_DATA_SOURCE`, `WATTALIS_DIRECTORY_TOKEN` y `WATTALIS_MEDIA_URL`.

## 8. Modelo de datos

Migración: [`supabase/migrations/20261207090000_public_directory.sql`](../supabase/migrations/20261207090000_public_directory.sql).

| Tabla | Propósito |
| --- | --- |
| `directory_specialties` | Catálogo de especialidades del sitio público (una prueba verifica que coincida con [`catalog.ts`](../src/features/directory/catalog.ts)). |
| `directory_locations` | Sedes: datos públicos de cada consultorio. |
| `directory_profiles` | Perfil (uno por profesional): copia de trabajo, estado, slug y foto fija publicada. |
| `directory_photos` | Retrato o fotos de una sede: clave privada, ruta pública, alt, pie, tamaño real, consentimiento y si existe la copia pública. |
| `directory_profile_locations` | Sedes que muestra cada perfil, su orden y si se muestra su horario. |
| `directory_profile_services` | Servicios que muestra cada perfil, si se publica el precio y en qué sedes (vacío = todas). |
| `directory_office_hours` | Horario de atención informativo por perfil y sede, sin traslapes. |
| `private.directory_api_tokens` | Hashes de los tokens del sitio público. |

RPC: `directory_create_profile`, `directory_profile_check` (vista previa, requisitos y cambios sin publicar), `directory_publish`, `directory_withdraw`, `directory_set_profile_locations`, `directory_set_profile_services`, `directory_set_office_hours`, `directory_media_state`, `directory_media_mark` y `directory_published_profiles` (lectura pública con token).

## 9. Probarlo en el modo de prueba

```bash
WATTALIS_DIRECTORY_TOKEN=wdt_prueba_local_con_al_menos_32_caracteres npm run dev
```

1. Entra con «Pruebas» (Laura, Administración de Clínica Arboleda) y ve a **Perfil público**. El perfil de la *Dra. Ana Ruiz* ya está en borrador, con su sede, servicios y horario.
2. En su perfil, sube un retrato (texto alternativo y casilla de consentimiento) y pulsa **Publicar**.
3. `curl -H "Authorization: Bearer wdt_prueba_local_con_al_menos_32_caracteres" http://localhost:3000/api/public/directory/professionals`
4. «Ver como» → Profesional (Ana Ruiz): ve solo su perfil, edita su biografía y puede publicar o retirar el suyo. «Ver como» → Recepción: no ve «Perfil público».

## 10. Pruebas

| Requisito | Dónde |
| --- | --- |
| La API no entrega `draft` ni `withdrawn`, tampoco por slug (404), ni de organizaciones sin derecho | `tests/unit/directory-api.test.ts`, `tests/db/directory.test.ts` |
| Solo claves del contrato (lista permitida en todos los niveles) | `tests/unit/directory-contract.test.ts`, `directory-api.test.ts`, `tests/db/directory.test.ts` |
| Un campo no aprobado se omite | `directory-contract.test.ts`, `directory-api.test.ts`, `tests/db/directory.test.ts` |
| 401 sin token válido (y token no registrado o revocado en la base) | `directory-api.test.ts`, `tests/db/directory.test.ts` |
| Fotos sin EXIF ni GPS, con alt; formatos y tamaños rechazados | `tests/unit/directory-image.test.ts`, `tests/db/directory.test.ts` |
| Un profesional no publica perfiles ajenos ni cambia datos de Administración; Recepción no ve la sección | `tests/unit/directory-permissions.test.ts`, `tests/db/directory.test.ts` |
| La foto fija en TypeScript (modo de prueba) es idéntica a la de SQL | `tests/db/directory.test.ts` |
| Recorrido en navegador real (subida, publicación, API, foto sin EXIF, retiro, Recepción, teléfono) | `tests/e2e/perfil-publico.e2e.mjs` (opcional, ver `tests/e2e/README.md`) |

## 11. Pendiente

- **Confirmar**: que el perfil de un profesional **desactivado** deje de salir en la API (hoy es así).
- **Zona horaria**: el contrato pide horas del centro de México. Las horas se publican tal como se escriben y la pantalla avisa si el espacio usa otra zona. Falta acordar con el sitio público qué hacer con sedes en otras zonas (p. ej. Tijuana o Cancún).
- **Ubicación a partir de la dirección** (geocodificación): hoy se marca con el pin o con latitud y longitud. Hay que elegir un proveedor (Nominatim tiene límites de uso; Google o Mapbox requieren clave).
- **Especialidades**: el catálogo es exactamente el del sitio público. Cualquier especialidad nueva se agrega primero allá y después en `directory_specialties` y `catalog.ts`.
- **Facturación real**: cuando las suscripciones se lean de PostgreSQL, el filtro por plan deberá pasar a `directory_published_profiles`. Hoy se aplica en la ruta con el servicio de facturación de demostración.
- **Fase 2**: recibir en la app los reportes de «información incorrecta», y avisar al sitio al publicar (*webhook*).
- **Infraestructura**: crear el bucket, la distribución de CloudFront, el certificado y las credenciales (sección 6). El código de S3 y CloudFront no se ha probado contra AWS real, solo con el almacén en memoria.
