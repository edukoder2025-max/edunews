# El Irónico — sitio editorial, Fase 1 (aislado)

Este directorio contiene únicamente la base técnica de Fase 1 para la reconstrucción del sitio: fuentes RSS de metadata, un modelo editorial aditivo, clientes Supabase server-only y una ruta de ingesta autenticada. El producto PWA privado existente vive en la raíz del repositorio y permanece intacto. La configuración raíz `vercel.json`, sus builders, sus rutas, migraciones y datos no se cambian.

## Límites de contenido y datos

- El RSS es solo insumo interno de investigación. No se descarga ni persiste cuerpo, bajada, descripción, imagen, categoría ni texto de notas. Solo se leen en memoria título exacto, URL de origen y fecha; se conserva el título, normalización y SHA-256.
- Las notas nuevas y los cambios de titular quedan en `draft`; un cambio de titular retira el registro actualizado de publicación hasta revisión. No hay ruta de publicación en esta fase.
- `feeds.json` contiene diez medios. Todos están `active: false`, y el interruptor inicial `config.ingesta_habilitada` también es `false`. La ruta HTTPS omite fuentes desactivadas y endpoints sin HTTPS. Los canales cuyo endpoint no quedó expuesto en metadata oficial siguen en `null`; URLs HTTP antiguas están señaladas para verificación y también quedan inactivas.
- No se consultaron endpoints RSS ni se escribieron filas reales durante esta implementación. Las pruebas usan XML sintético en memoria.
- `0001_init.sql` crea tablas nuevas y no altera ni borra tablas históricas. Debe revisarse antes de decidir el proyecto de base de datos; **no se aplicó**.

## Archivos de Fase 1

- `feeds.json`: diez fuentes; páginas oficiales de catálogo consultadas solo como metadata. `verification_note` explica los endpoints aún pendientes.
- `supabase/migrations/0001_init.sql`: medios, titulares, puntajes, cambios de titular, grupos, vínculos, informes, correcciones, revisiones, suscripciones push, configuración y uso de API; índices, políticas RLS, lectura pública solo de filas publicadas, y RPC transaccional de ingesta restringida a `service_role`.
- `src/lib/supabase-server.ts`: clientes anon (SELECT filtrado por RLS) y service-role, ambos server-only.
- `src/app/api/jobs/ingesta/route.ts`: cron GET, autorización `Bearer CRON_SECRET`, lectura del inventario, parseo RSS, límite de tamaño/tiempo y conteos JSON.
- `src/lib/ingestion.ts` / `rss.ts`: contrato testeable, validación de autorización, normalización NFKC, SHA-256 y selección mínima de campos.
- `tests/`: fixtures sintéticos para 401, parser RSS, URL/hash repetidos y cambio que se guarda como borrador.
- `vercel.json`: configuración de cron del subproyecto. No activa nada mientras no exista un proyecto Vercel separado con `site/` como root; no se enlazó ni desplegó proyecto.

## Puertas de configuración que siguen cerradas

1. Aprobar un proyecto Supabase separado para el sitio y revisar la migración; no usar el esquema privado `app_private` ni tablas históricas.
2. Antes de dar acceso admin, configurar exactamente el mismo `ADMIN_EMAIL` como variable server-side y valor `public.config.admin_email`; la migración comienza con `null`, por lo que la comprobación admin falla cerrada.
3. Guardar `SUPABASE_SERVICE_ROLE_KEY` y un `CRON_SECRET` aleatorio de al menos 32 caracteres únicamente en el gestor secreto del hosting. No usar variables `NEXT_PUBLIC_*`.
4. Revisar términos/uso interno de cada RSS y confirmar todos los endpoints antes de cambiar `active` a `true`; cambiar además `ingesta_habilitada` manualmente con autorización.
5. Confirmar la arquitectura de despliegue y protección privada/producción antes de configurar un proyecto Vercel independiente. Nada de eso se hizo en Fase 1.

## Pruebas sintéticas

Desde este directorio, con Node.js 20+:

```sh
npm install --no-audit --no-fund
npm test
npm run typecheck
```

La workflow `.github/workflows/site-phase1-tests.yml` se limita a `v2` y ejecuta esos contratos; no despliega ni usa credenciales.

## Fase 2 — indicador de titulares (implementación aislada en `site/`)

La interfaz `/ranking` y `/medio/[slug]` sirve actualmente **fixtures sintéticos** con un aviso visible; no lee Supabase ni titulares reales. El trabajo del endpoint `POST /api/jobs/clickbait` requiere una habilitación server-side explícita (`CLICKBAIT_JOB_ENABLED=true`) además de `CRON_SECRET`; está deshabilitado por defecto. El endpoint procesa hasta 25 hashes únicos por ejecución, analiza únicamente el título exacto y su URL de origen, valida salida Zod y guarda cinco señales por titular. No descarga cuerpos de artículos, no reescribe titulares ni publica contenido.

Las claves deben existir solo en servidor: `GEMINI_GENERADORA_API_KEY` y `GEMINI_EDITORA_API_KEY`. El medidor es una señal descriptiva cautelosa, no una afirmación de intención del medio, verdad/falsedad o calidad. Las citas explicativas se limitan a fragmentos de hasta 15 palabras.

La migración existente `site/supabase/migrations/0001_init.sql` ya define `puntajes` y `api_usage`, junto a sus restricciones e índices; no se añadió ni aplicó migración. Antes de conectar el runtime queda revisar el esquema/RLS en un proyecto Supabase separado, validar las consultas de relación con el PostgREST del proyecto autorizado, revisar concurrencia/idempotencia bajo ejecuciones simultáneas y aprobar por separado cualquier configuración real de proveedor/hosting. No usar el esquema editorial histórico ni la app privada.

Pruebas sintéticas locales: `cd site && npm test && npm run typecheck && npm run build`. No usar claves Gemini reales, procesar fuentes reales ni habilitar la ruta sin autorización posterior.

## Fase 3 — comparativas y cambios (aislada en `site/`)

- `POST /api/jobs/agrupacion` requiere `CRON_SECRET` (Bearer, al menos 32 caracteres) y `GROUPING_JOB_ENABLED=true`; la variable de ejemplo está en `false`. Autentica y comprueba el interruptor antes de construir el cliente privilegiado. Lee solo titulares publicados del esquema editorial nuevo, hasta 200 por corrida, ignora los ya asociados y guarda nuevos grupos en `draft`; nunca publica ni modifica titulares.
- El algoritmo determinista versionado `tfidf-cosine+jaccard-v1` usa 70% de coseno TF-IDF y 30% de Jaccard, requiere puntuación media ≥0,34 y cada pareja ≥0,272, y exige titulares de al menos tres medios distintos. Se registran versión, umbral, puntuación y número de fuentes en el análisis preliminar. La agrupación textual no demuestra que los titulares describan el mismo hecho.
- Esta fase no llama a ningún proveedor de IA ni necesita claves Gemini; tres medios es el mínimo de admisión de un grupo y cualquier futura asistencia de IA requiere desarrollo y autorización por separado. La función determinista de cambios compara términos visibles, evita inferir motivos y limita su explicación a 60 palabras.
- `/comparador` y `/comparativas` muestran grupos solo cuando su estado es `published`; `/comparativas/[slug]` lista titulares atribuidos y enlaces, nunca cuerpos; `/cambios` presenta solo cambios y titulares publicados. Errores de lectura fallan cerrados con estados vacíos y aviso.
- No se agregó ni aplicó una migración: `grupos` y `grupo_titulares` ya existen en el esquema aditivo de Fase 1. Las pruebas son sintéticas; el workflow de `v2` valida tests, tipos y build de `site/`, sin despliegue ni secretos.
