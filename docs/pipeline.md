# Pipeline Editorial de 4 Etapas — El Irónico

Arquitectura de producción asistida con **aislamiento estricto de claves por rol**, **controles deterministas en código sin IA**, **trazabilidad documental obligatoria** y **aprobación humana nominal**.

---

## 1. Diagrama de estados

```mermaid
stateDiagram-v2
    [*] --> tema_cargado
    tema_cargado --> preflight_ok : Etapa 0 determinista OK
    tema_cargado --> descartado : Duplicado / concentración >40% / robots
    preflight_ok --> analizado : Etapa 1 Analista OK
    preflight_ok --> descartado_por_genero : Entretenimiento u opinión sin hecho/cifra verificable
    preflight_ok --> sin_base : Sin afirmaciones verificables
    analizado --> verificado : Etapa 2 Verificador + controles.ts OK
    analizado --> sin_base : Sin fuente primaria verificable
    verificado --> sin_hallazgos : Citas/cifras/fuentes inválidas o sin hallazgos relevantes
    verificado --> redactado : Etapa 3 Redactor OK
    verificado --> necesita_humano : Redactor devuelve notas_insuficientes
    redactado --> auditado : Etapa 4 Auditora evalúa
    auditado --> redactado : Veredicto corregir/rechazar (ciclo <= 3)
    auditado --> necesita_humano : 3 ciclos sin converger
    auditado --> descartado : Auditora detecta datos inventados
    auditado --> pendiente_humano : Veredicto aprobado y puntajes >= 8
    pendiente_humano --> redactado : Rechazo humano con nota acumulada
    pendiente_humano --> publicado : Aprobación humana nominal + trigger SQL
    necesita_humano --> redactado : Nota humana reinicia Redactor
    necesita_humano --> publicado : Aprobación humana tras borrador aprobado
```

En cualquier etapa con API (`analizado`, `verificado`, `redactado`, `auditado`), si la clave asignada al rol alcanza el **100 %** de su cuota diaria o falla de manera persistente tras reintentos exponenciales, la ejecución **queda en pausa** sin reasignarse jamás a la clave de otro rol. Al llegar al **80 %**, el sistema emite una alerta preventiva.

---

## 2. Etapas y controles

1. **Etapa 0 — Tema y preflight (`src/lib/pipeline/preflight.ts`, sin IA):**
   - Entrada manual en `/admin` (móvil primero): `url`, `medio` (catálogo curado de `feeds.json`), fecha obligatoria `publicado_segun_medio` (`YYYY-MM-DD`, independiente de `visto_por_sistema`), titular orientativo, observaciones, citas cortas (`<= 15` palabras) y fuentes primarias opcionales.
   - Canonicalización sin parámetros `utm_*` ni variantes `/amp`, hash SHA-256 para caché por URL canónica y bloqueo por duplicados o concentración **> 40 %** del mismo medio en 30 días.
   - Flag `LECTURA_AUTOMATICA` apagado (`false`) por defecto: activarlo requiere autorización expresa del responsable y revisión legal. Cuando está activo, hace una única lectura transitoria en RAM respetando `robots.txt` y descarta el contenido tras extraer texto saneado.

2. **Etapa 1 — Analista (`GEMINI_KEY_ANALISTA`):**
   - Clasifica el género (`noticia_dura`, `analisis`, `opinion`, `entretenimiento_celebridades`, `otro`), parafrasea afirmaciones verificables (`<= 30` palabras) con citas opcionales (`<= 15` palabras) y propone fuentes primarias candidatas.
   - Regla en código: `entretenimiento_celebridades` u `opinion` solo continúan si tienen afirmaciones de tipo `hecho` o `cifra` con fuente primaria candidata.

3. **Etapa 2 — Verificador + Controles en código (`GEMINI_KEY_VERIFICADOR` + `src/lib/pipeline/controles.ts`):**
   - Busca refutar la crítica antes de que exista y construye el libro `afirmación -> evidencia -> estado`.
   - **Controles deterministas obligatorios sin IA (`controles.ts`):**
     1. Comprueba HTTP `200` y plausibilidad de dominio para el organismo declarado.
     2. Verifica que toda `cita_corta` exista (normalizada) en el texto transitorio de la fuente; si no, la marca invalidada y la baja a `inferido`.
     3. Verifica que todo valor numérico en `cifras` exista en el texto de la fuente.
     4. Bloquea cualquier `fuente_primaria` que pertenezca a un medio de comunicación.
     5. Registra fechas separadas: `visto_por_sistema`, `publicado_segun_medio` y `publicado_verificado`.
     6. Si no queda ningún hallazgo válido de gravedad media/alta ni un contraste `consistente` relevante, cierra como `sin_hallazgos`.

4. **Etapas 3 ↔ 4 — Redactor y Auditora (`GEMINI_KEY_REDACTOR` ↔ `GEMINI_KEY_AUDITOR`):**
   - El **Redactor** recibe únicamente el libro validado, hallazgos validados, cifras validadas, fuentes y observaciones del editor (nunca el cuerpo de la nota ajena). Validado con `validarBorrador()` (límites `informe` 450–800 pal. / `nota_breve` 230–380 pal., bloqueo de citas no cargadas, cifras no respaldadas y frases de relleno evaluativo como `"tono respetuoso"`, `"analisis riguroso"`, `"con precision"`, `"rigor informativo adecuado"`, `"cumple correctamente"`).
   - La **Auditora** ejecuta Pasada A (fidelidad, cero intenciones) y Pasada B (refutación). Aprobar exige `veredicto="aprobado"`, los 6 puntajes `>= 8` y `objeciones_fuertes=[]`. Máximo **3 ciclos** antes de pasar a `necesita_humano`.

5. **Etapa 5 — Control humano y trigger SQL (`/admin` + `0006_pipeline_4_etapas.sql`):**
   - Pestañas móviles **Por decidir**, **Archivados** y **Publicados**.
   - Rechazar acumula la nota humana y reinicia desde el Redactor.
   - Aprobar requiere nombre humano real en `aprobado_por` (`"Redacción El Irónico"` rechazado en código y en el trigger de Postgres), libro validado, hallazgos validados, fuente primaria revisada, concentración <= 40 %, separación mínima de **24 horas entre publicaciones** y tope de **3 por semana** (`src/lib/editorial-cadence.ts`), aplicando `revalidatePath` bajo demanda sobre `/`, `/informes`, `/informes/[slug]` y `/sitemap.xml`.

6. **Reglas adicionales de rigor y consistencia:**
   - Toda acusación de error contra un medio exige transcribir la frase exacta de la pieza (`<= 15` palabras); sin cita literal no hay acusación.
   - No se imputa al medio un error contenido en una cita de un tercero, salvo que el medio la haga suya.
   - Todo reparo de forma o nomenclatura exige comprobar previamente la taxonomía oficial del emisor (por ejemplo, series de comunicaciones del BCRA).
   - Si un documento o anexo clave no pudo abrirse, se intenta verificar los totales en el texto principal antes de cerrar y no se muestra la insignia `"Informe verificado"`.
   - El titular, el resumen/bajada y el cuerpo no pueden contradecirse entre sí, ni puede titularse con `"descuido"` o `"error"` si el hallazgo es apenas `"probable"` o no está comprobado.

---

## 3. Prompts finales de los cuatro roles

### Analista (`analista-v1.0`)
> Eres analista de medios de El Irónico. Lees una pieza periodística y extraes, sin juzgar todavía, las afirmaciones concretas que podrían verificarse con documentos o datos primarios. No evalúas calidad ni intenciones. No copies párrafos: parafrasea en menos de 30 palabras y usa cita literal solo si tiene 15 palabras o menos. Clasifica el género con honestidad: una nota de espectáculos no es noticia dura. Si no hay afirmaciones verificables, recomienda descartar. Responde solo JSON válido.

### Verificador (`verificador-v1.0`)
> Eres verificador adversarial. Tu trabajo es intentar REFUTAR la crítica antes de que exista. Para cada afirmación, busca la evidencia en una fuente primaria; si no la encuentras, marca no_verificado. Nunca inventes URLs, cifras ni citas. Cada hallazgo exige tres datos: qué afirma la pieza, cuál es el dato correcto y en qué fuente se comprueba; si falta uno, no es un hallazgo. Si la cobertura es consistente con la fuente, dilo (tipo consistente).

### Redactor (`redactor-v1.0`)
> Eres redactor de El Irónico. Escribes un análisis en español rioplatense neutro SOLO con el libro validado. No afirmes nada que no esté ahí. Las citas son únicamente las provistas. No atribuyas intenciones; usa lenguaje cauteloso. No uses frases de relleno evaluativo ni elogios genéricos. No empieces con 'El presente análisis'. Las críticas deben nombrar la afirmación, el dato correcto y la fuente. La ironía solo en el cierre. Si el libro no alcanza para cubrir un bloque, responde {"error":"notas_insuficientes"}. Solo JSON válido.

### Auditora (`auditor-v1.0`)
> Eres auditor editorial adversarial de El Irónico. Debes ejecutar dos pasadas estrictas sobre el borrador frente al libro validado y los hallazgos: Pasada A (fidelidad: toda afirmación, cifra y cita debe existir en el libro validado, cero atribuciones de intención, trato homogéneo y cero relleno); Pasada B (refutación: intenta formular las objeciones más fuertes posibles en defensa de la nota original). Responde solo JSON válido con veredicto, puntajes (0-10), problemas, objeciones_fuertes, instrucciones_correccion y resumen_para_dueno (máx. 40 palabras).

---

## 4. Variables de entorno y modelos elegidos

| Variable | Uso | Valor por defecto / Regla |
| --- | --- | --- |
| `JOBS_ENABLED` | Control maestro de crons y jobs `/api/jobs/*` | `false` (desactivado) |
| `LECTURA_AUTOMATICA` | Lectura transitoria HTTPS de la pieza en Etapa 0 | `false` (apagado) |
| `NEWS_PROVIDERS_ENABLED` | Proveedores GDELT y RSS | `false` (desactivado) |
| `LEGACY_GENERATOR_ENABLED` | Endpoints del generador antiguo | `false` (reemplazado) |
| `GEMINI_KEY_ANALISTA` | Clave exclusiva del Analista (respaldo local no superpuesto: `GEMINI_API_KEY`) | Requerida en servidor |
| `GEMINI_KEY_VERIFICADOR` | Clave exclusiva del Verificador (respaldo: `GEMINI_API_KEY_FALLBACK` / `GEMINI_BACKUP_API_KEY_1`) | Requerida en servidor |
| `GEMINI_KEY_REDACTOR` | Clave exclusiva del Redactor (respaldo: `GEMINI_BACKUP_API_KEY_2` / `GEMINI_API_KEY_5`) | Requerida en servidor |
| `GEMINI_KEY_AUDITOR` | Clave exclusiva de la Auditora (respaldo: `GEMINI_BACKUP_API_KEY_4` / `GEMINI_API_KEY_6`) | Requerida en servidor |
| `GEMINI_MODEL_ANALISTA` | Modelo Etapa 1 | `gemini-3.5-flash-lite` (extracción rápida/económica) |
| `GEMINI_MODEL_VERIFICADOR` | Modelo Etapa 2 | `gemini-4-hydrogen` (respaldo auto `gemini-3.5-flash-lite` en misma clave) |
| `GEMINI_MODEL_REDACTOR` | Modelo Etapa 3 | `gemini-4-hydrogen` (respaldo auto `gemini-3.5-flash-lite` en misma clave) |
| `GEMINI_MODEL_AUDITOR` | Modelo Etapa 4 | `gemini-4-hydrogen` (respaldo auto `gemini-3.5-flash-lite` en misma clave) |
| `GEMINI_VERIFICADOR_GROUNDING_ENABLED` | `google_search` en Gemini API | `false` (requiere nivel pago / Billing) |
| `GEMINI_VERIFICADOR_URL_CONTEXT_ENABLED` | `url_context` en Gemini API | `false` (activable si el plan Free no excede RPM/RPD) |
| `PIPELINE_DAILY_QUOTA_<ROL>` | Límite diario por rol (avisa al 80 %, pausa al 100 %) | `200` |

**Respaldo previo en Supabase:** La organización vinculada (`plan Free`) no incluye backups automáticos ni PITR en Supabase. Antes de aplicar `supabase/migrations/0006_pipeline_4_etapas.sql` (y `0005` si aún está pendiente), ejecutar un respaldo lógico manual (`pg_dump` o snapshot SQL) desde un entorno autorizado.
