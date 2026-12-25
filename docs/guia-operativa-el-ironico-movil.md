# Guía Operativa Móvil y en la Nube — El Irónico

> **Manual de referencia para operar `elironico.com` desde Antigravity Mobile con la PC apagada.**
> Incluye el flujo de **Remote Agents**, todas las reglas editoriales vigentes (incluidas las **7 reglas nuevas**), las **6 tareas automáticas** con prompts autocontenidos listos para copiar, los **12 comandos CLI** de la cola y la resolución de bloqueos frecuentes.

| Dato clave | Valor oficial |
| :--- | :--- |
| Sitio público | `https://elironico.com` |
| Panel editorial (privado) | `https://elironico.com/admin` |
| Repositorio GitHub | `https://github.com/edukoder2025-max/edunews` |
| Rama productiva obligatoria | **`rename/elironico`** *(NO usar `main`: conserva un commit inicial antiguo)* |
| Editor responsable | **Israel Sarmiento** · `sarmientoisrael118@gmail.com` |
| Zona horaria de las tareas | `America/Argentina/Buenos_Aires` |
| Documento técnico complementario | `docs/antigravity-worker.md` y `docs/pipeline.md` |

---

## 1. Cómo ejecutar todo con la PC apagada (`Remote Agents` vs. `Remote Control`)

El motivo por el que una tarea se detiene al apagar la computadora es la diferencia entre los dos modos de conexión de Antigravity:

| Característica | Remote Control (tu PC local) | Remote Agents (nube de Google) |
| :--- | :--- | :--- |
| Dónde corre el agente | En tu PC Windows (`C:\Users\flarr\.gemini\config\sidecars`) | En un entorno aislado administrado por Google |
| ¿Corre si apagás o suspendés la PC? | **No.** Al apagarse la PC se corta la sesión y las tareas locales no se disparan. | **Sí.** Sigue corriendo aunque apagues la PC o cierres el navegador. |
| Qué ve del repositorio | Tu carpeta local y tu archivo `.env.local` | El repo clonado desde GitHub (**rama `rename/elironico`**) y sus secretos remotos |
| Automatizaciones programadas (cron) | Sidecars locales | **Remote Agents → Automations** *(disponible en Google AI Pro, Google AI Ultra o Workspace compatible con Hosted remote agents)* |
| Memoria entre ejecuciones | Puede reutilizar o abrir conversación nueva | Cada ejecución programada abre **una conversación nueva independiente** (prompt 100 % autocontenido) |

### Paso a paso para dejarlo activo en el teléfono

1. **Verificá que GitHub tenga los últimos cambios**
   - En la nube, **Remote Agents** clona lo que está subido en GitHub.
   - Asegurate de trabajar siempre sobre la rama **`rename/elironico`** (no `main`).
2. **Elegí `Remote Agents` en Antigravity Mobile o `antigravity.google`**
   - Abrí la app **Antigravity Mobile** (Android / iOS) o `https://antigravity.google` e iniciá sesión con tu cuenta de Google.
   - En el selector de entorno de la parte superior, cambiá de tu PC local a **`Remote Agents`**.
   - Vinculá el repositorio **`edukoder2025-max/edunews`** en la rama **`rename/elironico`**.
3. **Configurá los secretos de Supabase y dependencias en el entorno remoto**
   - En tu PC el script `scripts/antigravity-queue.ts` lee `.env.local`, pero ese archivo **no se sube a GitHub** por seguridad.
   - Entrá a **`/env-setup`** o **Network Secrets** / variables de entorno del proyecto remoto y cargá **estas dos variables** (solo sus nombres; pegá tus valores reales únicamente en el panel privado de secretos):
     - `NEXT_PUBLIC_SUPABASE_URL` *(o `SUPABASE_URL`)*
     - `SUPABASE_SERVICE_ROLE_KEY`
   - Verificá que el script de inicialización del entorno instale las dependencias con `npm ci` (o `npm install`).
4. **Creá las automatizaciones dentro de `Remote Agents → Automations`**
   - Las 6 automatizaciones locales guardadas en tu PC **no se sincronizan solas** a la nube.
   - Creá las 6 tareas dentro de **Remote Agents** usando la pestaña **Automations** (o `/automation`), pegando exactamente los **prompts autocontenidos** de la **Sección 4** de esta guía.
   - Recordá que toda automatización nueva nace en estado **pausado**: activala manualmente después de revisar permisos.
5. **Desactivá las 6 copias locales en tu PC**
   - Una vez activas en **Remote Agents**, apagá las 6 tareas locales de Windows (`el-ironico-radar-diario`, `el-ironico-redactor-diario`, `el-ironico-salud-sitio`, `el-ironico-vigia-correcciones`, `el-ironico-equilibrio-semanal` y `el-ironico-resumen-semanal`) para evitar ejecuciones duplicadas cuando prendas la computadora.
6. **Flujo diario desde el celular**
   - Las tareas corren en la nube, escriben en Supabase (`pipeline_ejecuciones` y `editorial_operaciones`) en estado `pendiente_humano` o `candidata`, y Antigravity Mobile te avisa por notificación push cuando terminan o necesitan una decisión.
   - Vos entrás a **`https://elironico.com/admin`** desde el teléfono, revisás, aprobás o devolvés con notas. **Nada se publica solo.**

---

## 2. Reglas innegociables, jerarquía de fuentes y las 7 reglas nuevas

### 2.1 Límites innegociables (Instrucciones Maestras)

- **Aprobación humana obligatoria:** ninguna tarea ni comando CLI puede pasar un informe a `published`. Todo queda en `candidata` o `pendiente_humano` hasta la firma nominal de **Israel Sarmiento** en `/admin`.
- **No borrar datos:** retirar contenido significa cambiar su estado (`despublicado`, `descartado`). Las migraciones son siempre aditivas.
- **Sin pagos, correos ni crons ocultos:** no enviar correos desde las tareas, no activar anuncios ni proveedores no autorizados.
- **Respeto de acceso y copyright:** no saltar muros de pago, respetar `robots.txt`, no guardar cuerpos completos, bajadas, resúmenes largos ni imágenes de notas ajenas. Persistir únicamente URL canónica, medio, fechas, datos derivados propios y **citas textuales de hasta 15 palabras** con enlace.
- **Sin invenciones:** no inventar cifras, nombres, cargos, biografías ni URLs. Lo no comprobado se marca `no_verificado`.
- **Calidad sobre cantidad:** en análisis editorial, un resultado `consistente` o `sin_hallazgos` es tan válido como detectar un error.

### 2.2 Jerarquía obligatoria de fuentes

| Clase | Qué incluye | Uso permitido |
| :--- | :--- | :--- |
| `fuente_primaria` | Texto original de decreto, ley, resolución (Boletín Oficial, InfoLeg, `argentina.gob.ar/normativa`), anexos oficiales, fallos judiciales y bases/informes técnicos originales (INDEC, BCRA). | Única clase que habilita **Informe verificado**. |
| `fuente_declarativa` | Comunicados oficiales de prensa, gacetillas o declaraciones de autoridades. | Sirve para documentar qué dijo el organismo, **no reemplaza** al texto de la norma. |
| `cobertura_analizada` | La pieza periodística evaluada (medio curado). | Nunca cuenta como fuente primaria. |
| `contexto` | Glosarios, antecedentes o referencias metodológicas complementarias. | Apoya la comprensión; no prueba un error factual. |

### 2.3 Reglas de análisis (Sección 4)

1. **Anacronismo:** una omisión solo vale si el documento ya estaba publicado **antes** de la fecha de la pieza auditada.
2. **Unidades:** declarar la unidad exacta de cada cifra (cargos, áreas, personas, pesos, USD, %). Si difieren, no hay contradicción.
3. **Cálculo propio:** toda cifra derivada se etiqueta *"cálculo propio a partir de X"*.
4. **Disponibilidad:** no se acusa omisión si la fuente primaria tampoco contiene el dato.
5. **Contexto del medio:** verificar si el mismo medio dio el dato en otra nota de la misma jornada.
6. **Error compartido:** detectar si otros medios repiten el mismo error y su origen común (comunicado, agencia, tuit).
7. **Género:** evaluar según `noticia_dura`, `analisis`, `opinion`, `entretenimiento_celebridades` u `otro`. Celebridades y opinión solo se auditan ante un error factual verificable.
8. **Fechas:** distinguir `visto_por_sistema`, `publicado_segun_medio` y `publicado_verificado`.
9. **Sin atribuir intenciones:** describir solo lo observable, nunca *"busca manipular"* o *"miente"*.
10. **Tres elementos del hallazgo:** qué afirma la pieza + dato correcto + fuente primaria exacta con ubicación (artículo, página, anexo, cuadro).
11. **Sin críticas de bajo valor:** descartar reparos como *"no enlaza la fuente"*, *"no incluye el anexo"*, estilo o tono.
12. **Comprobar antes de afirmar:** abrir el documento original y ubicar el pasaje; nunca citar de memoria.

### 2.4 Las 7 reglas nuevas implementadas en código

Estas reglas ya están activas en `editorial-schemas.ts`, `editorial-validator.ts`, `editorial-publish-guard.ts`, `editorial-cadence.ts`, `public-reports.ts` y el pipeline (`rename/elironico`):

1. **Cita literal obligatoria para acusar error (`≤ 15` palabras):** toda acusación contra un medio debe transcribir la frase exacta de la pieza con enlace. Sin cita, se bloquea.
2. **Citas de terceros no imputadas al medio:** no se atribuye al diario un error dicho por una persona entrevistada, salvo que el medio lo haga suyo explícitamente.
3. **Taxonomía del emisor antes de reparos formales:** todo reparo de forma o nomenclatura exige comprobar la taxonomía oficial del organismo (por ejemplo, en el BCRA la serie `"P"` corresponde oficialmente a Comunicados de Prensa, junto con `"A"`, `"B"` y `"C"`).
4. **Sello `"Informe verificado"` condicionado a documentos accesibles:** si un documento clave no pudo abrirse en la revisión, **no se usa `"Informe verificado"`** (se etiqueta `"Informe"`). Antes de desistir, intentar verificar los totales en el texto principal de la norma o descarga directa del anexo.
5. **Coherencia interna obligatoria:** `detectarContradiccionesInternas` verifica que titular, bajada, resumen y cuerpo no se contradigan entre sí (por ejemplo, no mezclar *"resolución"* con *"decreto"*).
6. **Titulares con `"descuido"` o `"error"` solo con hallazgo comprobado:** prohibidos cuando el hallazgo es *"probable"* o `hallazgoErrorComprobado === false`.
7. **Cadencia máxima de publicación:** máximo **2 a 3 publicaciones por semana** (ventana de 7 días), separadas por al menos **24 horas** entre sí (`MAX_PUBLICATIONS_PER_WEEK = 3`, `MIN_HOURS_BETWEEN_PUBLICATIONS = 24`). Nunca publicar varias en minutos.

---

## 3. Máquina de estados y operación diaria en `/admin` desde el celular

```text
candidata
   └─> (aprobación humana en /admin) ─> aprobada_por_humano
         └─> verificada ─> borrador ─> auditado ─> pendiente_humano
               └─> (firma humana nominal en /admin) ─> published

Salidas laterales:
  sin_hallazgos | sin_base | fuente_no_localizada | descartado_por_genero | necesita_humano | descartado
```

- **`fuente_no_localizada` no archiva la pieza:** pide la URL del documento primario en `/admin` para que vos la pegues y la tarea se reanude.
- **`sin_base`:** se buscó activamente y no existe documento primario contrastable.

### Qué hacer en cada pestaña de `https://elironico.com/admin`

| Pestaña | Qué contiene | Acción humana desde el celular |
| :--- | :--- | :--- |
| **`Candidatas`** *(KPI: Candidatas / Faltantes)* | Propuestas del Radar (`candidata`) y piezas esperando URL primaria (`fuente_no_localizada`). | Elegir qué piezas pasan a **En cola** (`aprobada_por_humano`), descartar las que no interesan o cargar la URL oficial faltante. |
| **`En cola`** | Piezas aprobadas por vos (`aprobada_por_humano`), encargos manuales (`tema_cargado`) o devoluciones (`necesita_humano`). | Esperar a que corra la **Tarea 2** (programada o a demanda desde el chat de Remote Agents). |
| **`Listos`** *(KPI: Listos para aprobar)* | Borradores auditados (`pendiente_humano`) con libro de evidencias, hallazgos, objeciones de la Auditora y puntajes. | Revisar evidencia y vista previa. **Aprobar y publicar** (si respeta cupo 40 % y cadencia 24 h / máx. 3 por semana) o **Rechazar con notas** (vuelve a **En cola**). |
| **`Archivados`** | Piezas en `sin_base`, `sin_hallazgos`, `descartado_por_genero` o `descartado` con motivo explícito. | Solo consulta e historial; nada se borra. |
| **`Operaciones`** *(KPI: Operaciones T3–T6)* | Reportes y propuestas de **Salud del sitio**, **Vigía de correcciones**, **Equilibrio semanal**, **Resumen semanal** y propuestas de **`propose-actions`**. | Leer el detalle y marcar **revisado** o **descartar**. Ninguna propuesta modifica informes publicados por sí sola. |
| **`Publicados`** | Informes actualmente visibles en `elironico.com` con su trazabilidad. | Consultar o despublicar manualmente si hiciera falta. |

---

## 4. Detalle exacto de las 6 Tareas Automáticas (prompts para `Remote Agents`)

Cada ejecución en **Remote Agents → Automations** arranca una conversación nueva sin memoria de corridas anteriores. **Copiá el cron y el prompt exacto** de cada tarea al crearla en la nube.

> **Nota sobre horarios:** todos están fijados en hora argentina (`CRON_TZ=America/Argentina/Buenos_Aires`).

### Tarea 1 — Radar de Verificación (diaria, 09:00)

- **Nombre sugerido:** `El Irónico · Tarea 1 Radar (0-5 candidatas)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 9 * * *`
- **Qué hace:** consulta medios curados, cupo del 40 % (30 días), temas de los últimos 14 días y cola activa; releva secciones de política, economía, sociedad y salud de las últimas 48 h; valida acceso HTTP 200 al texto original primario; puntúa `0–100` (`verificabilidad` 0–30, `relevancia_publica` 0–25, `riqueza_contraste` 0–20, `novedad` 0–15, `equilibrio` 0–10); encola **0 a 5 candidatas** (`candidata`) y registra las descartadas con motivo en `editorial_operaciones`. **Nunca redacta ni publica.**

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 1 — RADAR DE VERIFICACIÓN de El Irónico siguiendo docs/antigravity-worker.md en la rama rename/elironico:
1. Corré `npx tsx scripts/antigravity-queue.ts outlets` para obtener medios curados (feeds.json), concentración 30d (< 40%), temas cubiertos en últimos 14 días (recentTopics14d) y cola activa. Si falla la conexión a Supabase, informalo claro y detente.
2. Relevá secciones de política, economía, sociedad y salud de los medios curados en las últimas 48 horas. No busques errores: buscá afirmaciones fácticas verificables (cifras, normas, fechas, datos de INDEC, BCRA, Boletín Oficial, InfoLeg, ministerios).
3. Proponé entre 0 y 5 candidatas (NUNCA fuerces cantidad). Antes de proponer una pieza, LOCALIZÁ el documento primario en su texto original accesible (HTTP 200). Descartá y registrá en `descartadas` con motivo si: ya está analizada o en cola, el tema se cubrió en últimos 14 días, no hay texto original primario accesible (un comunicado solo no alcanza para Informe verificado), es celebridades u opinión sin hecho verificable, el medio supera 40% en 30d o hay muro de pago.
4. Para cada candidata incluí puntaje 0-100 (verificabilidad 0-30, relevancia_publica 0-25, riqueza_contraste 0-20, novedad 0-15, equilibrio 0-10), 3 a 6 afirmaciones (<=30 palabras), version_vista (ISO con fecha y hora), genero_sugerido, hipotesis_neutral, riesgos y documento primario exacto con URL y ubicación del pasaje.
5. Guardá `.radar-lote-temp.json` como `{"items":[...],"descartadas":[...]}` con `origen: "radar_diario"` (dejará cada propuesta en estado `candidata`), ejecutá `npx tsx scripts/antigravity-queue.ts enqueue .radar-lote-temp.json` y borrá el archivo temporal. NO redactes borradores ni publiques nada; esperá selección humana en /admin.
6. Cerrá con el reporte de la Sección 10: qué hiciste, qué descartaste y por qué, límites encontrados, decisiones necesarias de Israel y confirmación explícita de que no publicaste nada.
```

---

### Tarea 2 — De la Candidata Aprobada al Borrador (diaria, 10:00 o a demanda)

- **Nombre sugerido:** `El Irónico · Tarea 2 Redactor (solo aprobadas)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 10 * * *`
- **Qué hace:** consulta **exclusivamente** piezas en estado `aprobada_por_humano`, `tema_cargado` o `necesita_humano` (`list` ignora candidatas sin aprobar). Ejecuta 3 pasadas en orden: (1) verificación en fuente primaria original; (2) redacción solo desde el libro validado (`informe`: 7 párrafos, 450–800 palabras; o `nota_breve`: 4 párrafos, 230–380 palabras; `meta_descripcion ≤ 155` caracteres sin autoelogios); (3) auto-auditoría adversarial (6 puntajes `≥ 8` y `objeciones_fuertes: []`). Valida en seco con `validate` y envía a `pendiente_humano` con `submit`. **Nunca publica en `/informes`.**

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 2 — DE LA CANDIDATA APROBADA AL BORRADOR de El Irónico siguiendo docs/antigravity-worker.md en la rama rename/elironico:
1. Corré `npx tsx scripts/antigravity-queue.ts list`. Este comando devuelve ÚNICAMENTE piezas ya aprobadas por humano (aprobada_por_humano, tema_cargado, necesita_humano). Si `total` es 0, informalo y detente sin tocar candidatas no aprobadas.
2. Para cada pieza aprobada:
   a. Leé su detalle con `npx tsx scripts/antigravity-queue.ts show <ejecucionId>`.
   b. Pasada 1 (Verificación): abrí la pieza completa (si no hay paywall) y el documento primario en su texto original (comunicados van como `fuente_declarativa`, nunca como `fuente_primaria`). Registrá ubicación exacta, cita literal <=15 palabras, fechas (sin anacronismo en omisiones), unidades y error compartido. Antes de cualquier reparo formal o de nomenclatura, comprobá la taxonomía oficial del emisor (por ejemplo series "A", "B", "C" y "P" del BCRA). Si un documento clave falla al abrir, intentá verificar totales en el texto principal y NO uses la etiqueta "Informe verificado". Si la norma debería existir pero no ubicaste la URL, devolvé `veredicto: "fuente_no_localizada"` (NO archives); si no existe fuente primaria, `sin_base`.
   c. Pasada 2 (Redacción): escribí SOLO desde el libro validado (`informe` 7 párrafos / 450-800 pal. o `nota_breve` 4 párrafos / 230-380 pal.), `meta_descripcion` completa <=155 caracteres sin autoelogios, y `derecho_a_replica` si hay hallazgo de gravedad alta. Cumplí las 7 reglas nuevas: (1) toda acusación de error exige cita literal <=15 palabras de la pieza; (2) no imputes al medio una cita errónea de tercero salvo que el medio la haga suya; (3) taxonomía verificada en reparos de forma; (4) no usar "Informe verificado" con documento clave inaccesible; (5) cero contradicciones entre titular, bajada, resumen y cuerpo (no confundir resolución con decreto); (6) titulares con "descuido" o "error" solo con hallazgo comprobado (nunca "probable"); (7) evitar críticas de bajo valor ("no enlaza", "no incluye el anexo").
   d. Pasada 3 (Auto-auditoría adversarial): construí las mejores objeciones contra cada crítica; los 6 puntajes deben dar >=8 y `objeciones_fuertes: []`. Guardá `.worker-item-<id>.json`, corré `npx tsx scripts/antigravity-queue.ts validate .worker-item-<id>.json` y solo si pasa corré `npx tsx scripts/antigravity-queue.ts submit .worker-item-<id>.json` (pasa a `pendiente_humano`). Borrá el archivo temporal.
3. NUNCA publiques en /informes ni modifiques informes existentes. Cerrá con el reporte de la Sección 10 (qué hiciste, qué descartaste y por qué, límites, decisiones necesarias y confirmación de no publicación).
```

---

### Tarea 3 — Salud del Sitio (lunes, 08:00 y pre-AdSense)

- **Nombre sugerido:** `El Irónico · Tarea 3 Salud del Sitio (lunes 08:00)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 8 * * 1`
- **Qué hace:** auditoría **solo lectura** de rutas públicas, meta descripciones (`≤ 155` sin cortes ni autoelogios), Open Graph, `robots`/`noindex`, `/sobre` (Israel Sarmiento y `sarmientoisrael118@gmail.com`), concentración `> 40 %` y cumplimiento de reglas en informes publicados. Guarda el semáforo y recomendaciones en `editorial_operaciones` (`salud_sitio`, `pendiente_humano`).

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 3 — SALUD DEL SITIO (semanal y pre-AdSense) de El Irónico SIN MODIFICAR NADA:
1. Corré `npx tsx scripts/antigravity-queue.ts site-health` para auditar en solo lectura rutas públicas, meta descripciones (<=155 sin cortes ni autoelogios), Open Graph, robots/noindex, `/sobre` (Israel Sarmiento y sarmientoisrael118@gmail.com), concentración >40% y los informes publicados frente a las reglas vigentes.
2. Si hace falta revisar estilos o comportamiento responsive móvil a 390 px, inspeccioná archivos en lectura sin editar ni publicar nada.
3. NUNCA despubliques ni modifiques el sitio automáticamente: reportá semáforo, correcciones priorizadas y slugs recomendados para despublicar o verificar esperando confirmación humana, y cerrá con el reporte de la Sección 10.
```

---

### Tarea 4 — Vigía de Correcciones (diaria, 11:00)

- **Nombre sugerido:** `El Irónico · Tarea 4 Vigía de Correcciones (11:00)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 11 * * *`
- **Qué hace:** revisa los informes publicados en los últimos 30 días frente a sus URLs de cobertura y fuentes primarias (ignorando encabezados `Last-Modified` dinámicos cercanos a la hora de consulta). Si detecta cambios reales, deja propuesta de texto para `/correcciones` en `editorial_operaciones` (`vigia_correcciones`, `pendiente_humano`).

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 4 — VIGÍA DE CORRECCIONES (diaria) de El Irónico:
1. Corré `npx tsx scripts/antigravity-queue.ts vigia` para revisar informes publicados en los últimos 30 días frente a sus URLs de cobertura y fuentes primarias.
2. Si detectás cambios, actualizaciones normativas o modificaciones posteriores del medio, presentá el texto sugerido para `/correcciones` registrado en `editorial_operaciones` (tipo `vigia_correcciones`, estado `pendiente_humano`). NUNCA edites ni despubliques un informe publicado automáticamente.
3. Cerrá con el reporte de la Sección 10.
```

---

### Tarea 5 — Equilibrio y Concentración (domingos, 18:00)

- **Nombre sugerido:** `El Irónico · Tarea 5 Equilibrio Semanal (domingo 18:00)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 18 * * 0`
- **Qué hace:** calcula distribución de las últimas 4 semanas por medio (umbral `> 40 %`), tema, gravedad y proporción `consistente` vs. `con_hallazgos` (alerta de sesgo de selección si supera el `85 %` críticos). Sugiere el equilibrio para la semana siguiente respetando el máximo de 2 a 3 publicaciones por semana.

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 5 — EQUILIBRIO Y CONCENTRACIÓN (semanal) de El Irónico:
1. Corré `npx tsx scripts/antigravity-queue.ts balance` para calcular la distribución de informes y candidatas de las últimas 4 semanas por medio (>40%), tema, gravedad y proporción `consistente` vs `con_hallazgos`.
2. Si la proporción crítica supera el umbral de alerta, destacá el posible sesgo de selección y proponé el equilibrio objetivo de la semana siguiente (respetando el máximo de 2 a 3 piezas publicadas por semana separadas al menos 24 horas).
3. Cerrá con el reporte de la Sección 10 sin modificar nada fuera de la cola operativa (`editorial_operaciones`).
```

---

### Tarea 6 — Borrador del Resumen Semanal (viernes, 16:00)

- **Nombre sugerido:** `El Irónico · Tarea 6 Resumen Semanal (viernes 16:00)`
- **Cron:** `CRON_TZ=America/Argentina/Buenos_Aires 0 16 * * 5`
- **Qué hace:** genera el borrador del boletín semanal con 3 hallazgos con datos, el medio con más aciertos documentables, una corrección o cambio notable y un espacio editorial de 2 a 3 líneas marcado *"Para completar por el editor"*. Queda en `editorial_operaciones` (`resumen_semanal`, `pendiente_humano`). **Nunca envía correos.**

**Prompt autocontenido para pegar en Remote Agents:**

```text
Ejecutá la TAREA 6 — BORRADOR DEL RESUMEN SEMANAL (viernes) de El Irónico:
1. Corré `npx tsx scripts/antigravity-queue.ts weekly-draft` para armar el borrador del boletín con tres hallazgos verificados de la semana, el medio con más aciertos documentables, una corrección o cambio notable y el bloque de opinión editorial de 2 a 3 líneas marcado como "Para completar por el editor".
2. El borrador queda guardado exclusivamente en `editorial_operaciones` con estado `pendiente_humano`. NUNCA envíes correos ni actives envíos en Brevo.
3. Cerrá con el reporte de la Sección 10.
```

---

## 5. Referencia exacta de los 12 comandos CLI (`scripts/antigravity-queue.ts`)

Todos se ejecutan desde la raíz del repo con `npx tsx scripts/antigravity-queue.ts <comando> [args]`. **Ninguno puede publicar en `informes` (`publishToInformes` lanza error explícito).**

| Comando | Tarea | Propósito exacto | Tabla escrita |
| :--- | :---: | :--- | :--- |
| `outlets` | T1 | Lista medios curados, concentración 30d (`< 40 %`), temas publicados en 14d y cola activa. | Solo lectura |
| `enqueue <lote.json>` | T1 | Valida y guarda `0..5` propuestas (`candidata`) y registra descartadas con motivo. | `pipeline_ejecuciones` + `editorial_operaciones` (`radar_lote`) |
| `approve-candidate <id> "<Nombre>" [nota]` | Humana | Pasa una `candidata` a `aprobada_por_humano` para habilitarla en la Tarea 2. | `pipeline_ejecuciones` |
| `list` | T2 | Devuelve **solo** piezas en `aprobada_por_humano`, `tema_cargado` o `necesita_humano`. | Solo lectura |
| `show <ejecucionId>` | T2 | Muestra el snapshot completo de una ejecución (afirmaciones, citas, notas humanas). | Solo lectura |
| `validate <file.json>` | T2 | Validación en seco: HTTP 200, citas literales, cifras, anacronismo, `validarBorrador` y Auditora. | Solo lectura |
| `submit <file.json>` | T2 | Aplica el resultado validado (`pendiente_humano`, `fuente_no_localizada`, `sin_base` o `sin_hallazgos`). | `pipeline_ejecuciones` y tablas hijas |
| `site-health [baseUrl]` | T3 | Auditoría de lectura sobre rutas, meta/OG, `/sobre`, concentración y publicados. | `editorial_operaciones` (`salud_sitio`) |
| `vigia` | T4 | Comprueba cambios en notas/fuentes de informes publicados en últimos 30 días. | `editorial_operaciones` (`vigia_correcciones`) |
| `balance` | T5 | Calcula distribución 4 semanas por medio, tema, gravedad y proporción crítica. | `editorial_operaciones` (`equilibrio_semanal`) |
| `weekly-draft` | T6 | Genera borrador del newsletter semanal pendiente de revisión editorial. | `editorial_operaciones` (`resumen_semanal`) |
| `propose-actions <file.json>` | Puntual | Valida borradores propuestos con `validarBorrador` y encola despublicaciones o correcciones **sin aplicarlas**. | `editorial_operaciones` (`vigia_correcciones`) |

---

## 6. Plantillas rápidas para pedir acciones desde el teléfono

En **Antigravity Mobile → Remote Agents** (chat del repo `edukoder2025-max/edunews`, rama `rename/elironico`), podés mandar mensajes cortos como estos:

- **Correr una tarea a demanda:**
  `Ejecutá la Tarea 1 siguiendo docs/guia-operativa-el-ironico-movil.md y reportá con la Sección 10.`
- **Redactar candidatas ya aprobadas:**
  `Ejecutá la Tarea 2 solo sobre las aprobadas en la cola y dejá los borradores en pendiente_humano.`
- **Aprobar una candidata desde el chat:**
  `Aprobá la candidata <ejecucionId> a nombre de "Israel Sarmiento" con nota "Verificar anexo original" usando approve-candidate.`
- **Proponer una corrección o despublicación sin tocar producción:**
  `Prepará una propuesta para <slug> usando propose-actions en editorial_operaciones (estado pendiente_humano, sin aplicar sobre informes).`
- **Revisar estado rápido de la cola y la salud:**
  `Corré outlets y list en solo lectura y decime cuántas candidatas, aprobadas y alertas de concentración hay hoy.`

---

## 7. Checklist de puesta en marcha y resolución rápida de problemas

### Checklist inicial (una sola vez)

- [ ] Rama `rename/elironico` actualizada en GitHub (`git push origin rename/elironico`).
- [ ] Entorno **Remote Agents** abierto en Antigravity Mobile o `antigravity.google`.
- [ ] Repositorio vinculado: `edukoder2025-max/edunews`, rama **`rename/elironico`**.
- [ ] Secretos configurados en el entorno remoto: `NEXT_PUBLIC_SUPABASE_URL` (o `SUPABASE_URL`) y `SUPABASE_SERVICE_ROLE_KEY`.
- [ ] Script de setup remoto ejecutando `npm ci` (o `npm install`).
- [ ] Las 6 automatizaciones creadas en **Remote Agents → Automations** y **activadas**.
- [ ] Las 6 copias locales en Windows desactivadas para evitar duplicados.
- [ ] Primera prueba manual disparada desde el teléfono (`Tarea 1` o `Tarea 3`) y verificada en `https://elironico.com/admin`.

### Solución rápida de bloqueos frecuentes

| Síntoma / error | Causa habitual | Solución |
| :--- | :--- | :--- |
| Las tareas no corren al apagar la PC | Siguen activas solo en **Remote Control** (PC local) y no en **Remote Agents** | Crealas en **Remote Agents → Automations** y apagá las locales. |
| `Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY` | El entorno remoto no tiene los secretos cargados | Agregá ambas variables en `/env-setup` o **Network Secrets**. |
| No aparece `scripts/antigravity-queue.ts` o faltan las 7 reglas | El entorno remoto clonó `main` en lugar de `rename/elironico` | Cambiá la rama del proyecto remoto a **`rename/elironico`**. |
| La automatización en la nube nunca se dispara | Sigue en estado **Pausado** o el plan no incluye automatizaciones remotas | Activala en **Remote Agents → Automations** y verificá tu plan. |
| `list` devuelve `total: 0` | Las piezas todavía están en `candidata` (sin aprobación humana) | Entrá a `/admin` → **Candidatas** y aprobá al menos una. |
| Se bloquea la publicación por cadencia | Ya hubo 3 publicaciones en 7 días o pasaron menos de 24 h desde la última | Esperá al menos 24 h (máx. 2–3 notas por semana). |
| Se bloquea por concentración `> 40 %` | Un mismo medio concentra más del 40 % de los últimos 30 días | Priorizá candidatas de otros medios curados para equilibrar. |
| Estado `fuente_no_localizada` | La norma existe pero el agente no encontró su URL pública | Cargá manualmente la URL oficial en `/admin` → **Candidatas**. |

---

*El Irónico (`elironico.com`) · Responsable editorial: Israel Sarmiento (`sarmientoisrael118@gmail.com`) · Rama productiva: `rename/elironico`.*
