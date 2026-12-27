# Protocolo Worker Híbrido de Antigravity — El Irónico (Instrucciones Maestras)

Este documento define cómo Antigravity opera las **6 tareas editoriales y de control** sobre `elironico.com` respetando los límites innegociables de las Instrucciones Maestras, el **[Protocolo de Redacción Profunda](./protocolo-redaccion-profunda.md)** y el **[Protocolo Maestro de Investigación Profunda](./protocolo-maestro-investigacion-profunda.md)** (**en caso de conflicto, prevalece la regla más estricta**).

## 1. Principios innegociables y jerarquía de fuentes

1. **Nada se publica sin aprobación humana explícita** de **Israel Sarmiento** (`estado: "pendiente_humano"` hasta firma en `/admin`, siempre acompañada de la **ficha de aprobación de 5 puntos** y respetando la **cuarentena mínima de 3 horas**).
2. **Una nota a la vez:** cada pieza se audita y redacta de principio a fin antes de pasar a la siguiente. Nunca se publican dos piezas en lote ni al mismo tiempo.
3. **Jerarquía estricta de fuentes**:
   - `fuente_primaria`: texto original completo de la norma (considerandos, artículos y anexos en Boletín Oficial / InfoLeg / `argentina.gob.ar/normativa`), fallos o bases estadísticas originales (INDEC, BCRA). **Leer solo un comunicado o resultados de búsqueda no habilita un Informe verificado.**
   - `fuente_declarativa`: comunicados oficiales de prensa o declaraciones de autoridades.
   - `cobertura_analizada`: pieza periodística evaluada (medio curado en `feeds.json`).
   - `contexto`: glosarios o antecedentes complementarios.
4. **Cero muros de pago y cero almacenamiento de cuerpos ajenos**: no saltar paywalls ni guardar cuerpos/imágenes de notas ajenas; registrar `version_vista` y **hash SHA-256 del titular**; citas textuales de máx. 15 palabras con enlace.
5. **Reglas de análisis (Sección 4 + Fase 3 — 10 Pruebas de Robustez)**: calendario y aritmética verificados con código, sin anacronismos por fecha/hora de publicación, unidades declaradas, criterio del medio (`"no coincide con X"` si no declara criterio), origen del dato/error compartido, taxonomía/convención del emisor, revisiones y redondeos `±1` tratados como tales, explicación inocente y relevancia.
6. **Ritmo y compuertas (Protocolo de Redacción Profunda)**:
   - **Fase inicial (2 semanas):** máximo **1 informe por día**.
   - **Objetivo:** hasta **2 informes por día** en horarios fijos (**12:00 y 18:00 ART**), separados por al menos **4 horas**.
   - **Cuarentena mínima:** **3 horas** entre borrador final y publicación, reabriendo la pieza y el documento primario justo antes de publicar.
   - **Regla de bajada automática:** si en 7 días hay `> 1` corrección o cualquier error de gravedad `alta` en una pieza publicada, el ritmo baja a **1 por día** hasta cumplir 7 días sin correcciones con confirmación humana.
7. **Exhaustividad documental y de datos (regla adicional)**: en **Tarea 1** y **Tarea 2**, recopilar con precisión todos los datos verificables centrales de cada nota (cifras, fechas y hechos comprobables) y localizar todos los documentos primarios posibles que mencione o involucre el artículo (norma principal, anexos, resoluciones complementarias, cuadros o informes técnicos originales), contrastando el texto al pie de la letra.
8. **Vigencia temporal y contraste posterior (regla adicional)**: según la fecha de publicación de la nota (`publicado_segun_medio`), indagar activamente en **Tarea 1** y **Tarea 2** si entre esa fecha y el día actual salió otro artículo más reciente (del mismo medio o de otros medios curados) o un documento primario posterior (fe de erratas, modificatoria, nueva resolución o actualización estadística) que actualice o contradiga las cifras o afirmaciones de la nota original. Si existe una contraposición posterior, documentarla con fecha exacta y separar explícitamente lo vigente al momento de la nota analizada (sin cometer anacronismo) de la actualización o contradicción posterior.
9. **Reglas adicionales de rigor editorial (estrictas)**:
   - No se audita ninguna pieza sin enlazarla en la ficha de fuentes (`cobertura_analizada` con URL, medio, fecha y titular exacto); el titular y toda cita de la pieza se comprueban textualmente contra la versión vista (si no coinciden, se corrige o se retira).
   - Antes de llamar `"inferencia"` a algo, consultar la fuente oficial específica: si el organismo ya lo documentó (p. ej. el PIB para una recesión técnica), es un **hecho**.
   - Para juzgar `"lideraron las bajas"`, usar **incidencias** (p.p.), no variaciones porcentuales, y declarar la unidad.
   - Prohibido atribuir causas (estacionales, metodológicas, etc.) sin cita expresa de la fuente.
   - Si el informe solo confirma cifras sin ninguna discrepancia relevante, no es un informe: se archiva como `sin_hallazgos`.
   - La sección `"Qué quedó afuera"` solo se muestra cuando existen omisiones verificadas.

## 2. Flujo de estados y comandos CLI (`scripts/antigravity-queue.ts`)

```text
candidata -> aprobada_por_humano -> verificada -> borrador -> auditado -> pendiente_humano -> publicado (solo humano)
Salidas laterales: sin_hallazgos | sin_base | fuente_no_localizada (pide URL en /admin sin archivar) | descartado_por_genero | necesita_humano | descartado
```

### Tarea 1 — Radar de verificación (diaria, mañana: Fase 0 y Fase 1 Pasada 1)
- Ejecutar `npx tsx scripts/antigravity-queue.ts outlets` para conocer medios curados (`feeds.json`), concentración 30d (`≤ 40 %`), temas cubiertos en los últimos 14 días y cola activa.
- **Compuerta Fase 0:** solo proponer piezas con `>= 3` afirmaciones verificables, documento primario completo y accesible, sin muro de pago y sin concentración `> 40 %`. Si ninguna cumple, no cubrir el cupo.
- Registrar en la lectura de la pieza `version_vista` (fecha y hora), hash SHA-256 del titular (sin guardar texto completo) y citas `≤ 15 palabras`.
- Calcular puntaje `0–100` (`verificabilidad` 0–30, `relevancia_publica` 0–25, `riqueza_contraste` 0–20, `novedad` 0–15, `equilibrio` 0–10).
- Encolar con `npx tsx scripts/antigravity-queue.ts enqueue <lote.json>` (formato `{ "items": [...], "descartadas": [...] }`): deja `0..5` piezas en estado **`candidata`** (y registra las descartadas en `/admin`). **No redactar**; esperar aprobación humana (`aprobada_por_humano`).

### Tarea 2 — De la candidata aprobada al borrador (una nota a la vez, Fases 1–7)
- Consultar `npx tsx scripts/antigravity-queue.ts list` (excluye automáticamente `candidata`s no aprobadas) y `npx tsx scripts/antigravity-queue.ts show <id>`. Procesar **una nota completa de principio a fin** antes de abrir la siguiente.
- **Fases 1–2 (Lectura y documento completo):** dos pasadas de la pieza (`version_vista`, hash SHA-256 del titular, citas `≤ 15 pal.`, encuadre observable) y lectura íntegra del documento primario (considerandos, artículos y anexos). Si un anexo clave no abre, marcar `documento_clave_inaccesible: true` y no usar `"verificado"`.
- **Fase 3 (10 Pruebas de Robustez obligatorias con evidencia anotada):** verificar con código calendario (día de la semana) y aritmética (fórmulas), anacronismo por fecha de publicación, unidades, criterio del medio (`"no coincide con X"`), origen, convención/taxonomía, revisiones/redondeos `±1`, explicación inocente y relevancia. Si un hallazgo falla una prueba, retirarlo o degradarlo.
- **Fases 4–5 (Plan y Redacción por capas):** esquema previo falsable; manifiesto Capa 1 (`oración → fuente_url → ubicación`); tabla corta `afirmación | documento | estado`; longitud **`informe` 600–900 pal.** o **`nota_breve` 300–400 pal.**; titular `≤ 90` chars sin `"falla"`, `"yerra"`, `"descuido"` ni `"error"` salvo las 10 pruebas superadas y criterio explícito del medio; prohibido repetir `"X acierta, pero…"` más de una vez por semana; meta descripción completa `≤ 155` chars sin autoelogios; `derecho_a_replica` si hay hallazgo `alta`.
- **Fases 6–7 (Revisión adversarial, mecánica y Ficha de Aprobación):** objeciones de lector hostil, chequeo mecánico en código, los 6 puntajes `>= 8` con `objeciones_fuertes: []`, **ficha de aprobación de 5 puntos** completa y registro de inicio de **cuarentena de 3 horas**.
- Validar en seco con `validate` y subir con `submit` (pasa a `pendiente_humano` o a salida lateral `sin_hallazgos` / `sin_base` / `fuente_no_localizada`).

### Tareas 3, 4, 5 y 6 (Operaciones de control sin modificar lo publicado)
- `npx tsx scripts/antigravity-queue.ts site-health [baseUrl]` (**Tarea 3**, semanal / pre-AdSense): auditoría de lectura sobre rutas, meta/OG, `/sobre` con **Israel Sarmiento** y **sarmientoisrael118@gmail.com**, concentración y piezas publicadas, proponiendo `slugsADespublicar` sin aplicarlos.
- `npx tsx scripts/antigravity-queue.ts vigia` (**Tarea 4**, diaria — Fase 8): revisa publicados en 30 días, verifica si el medio corrigió o cambió el documento y propone avisos para `/correcciones` (que cuentan para la regla de bajada).
- `npx tsx scripts/antigravity-queue.ts balance` (**Tarea 5**, semanal): métricas del protocolo (publicados, correcciones, proporción consistente vs. con hallazgos, hallazgos de gravedad alta, informes que fallaron robustez, tiempo medio de revisión, distribución por medio, regla de bajada) y **alerta de sesgo de selección cuando más del 50 % son críticos**.
- `npx tsx scripts/antigravity-queue.ts weekly-draft` (**Tarea 6**, viernes): deja borrador del resumen semanal en `pendiente_humano` con campo `"Para completar por el editor"` (sin enviar correos).

