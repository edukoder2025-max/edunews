# Protocolo Worker Híbrido de Antigravity — El Irónico (Instrucciones Maestras)

Este documento define cómo Antigravity opera las **6 tareas editoriales y de control** sobre `elironico.com` respetando los límites innegociables de las Instrucciones Maestras.

## 1. Principios innegociables y jerarquía de fuentes

1. **Nada se publica sin aprobación humana explícita** de **Israel Sarmiento** (`estado: "pendiente_humano"` hasta firma en `/admin`).
2. **Jerarquía estricta de fuentes**:
   - `fuente_primaria`: texto original de la norma (decreto, ley, resolución en Boletín Oficial / InfoLeg / `argentina.gob.ar/normativa`), anexos, fallos o bases estadísticas originales (INDEC, BCRA). **Leer solo un comunicado no habilita un Informe verificado.**
   - `fuente_declarativa`: comunicados oficiales de prensa o declaraciones de autoridades.
   - `cobertura_analizada`: pieza periodística evaluada (medio curado en `feeds.json`).
   - `contexto`: glosarios o antecedentes complementarios.
3. **Cero muros de pago y cero almacenamiento de cuerpos ajenos**: no saltar paywalls ni guardar cuerpos/imágenes de notas ajenas; citas textuales de máx. 15 palabras con enlace.
4. **Reglas de análisis (Sección 4)**: sin anacronismos (`fecha_documento <= publicado_segun_medio` en omisiones), declarar unidades, etiquetar cálculo propio, chequear contexto del medio en la misma jornada y error compartido, juzgar según género, no atribuir intenciones, bloquear críticas de bajo valor (`no enlaza`, `no incluye el anexo`, estilo/tono) y verificar ubicaciones textuales exactas.
5. **Ritmo (Sección 9)**: máximo **2 a 3 piezas publicadas por semana**, repartidas en el tiempo.
6. **Exhaustividad documental y de datos (regla adicional)**: en **Tarea 1** y **Tarea 2**, recopilar con precisión todos los datos verificables centrales de cada nota (cifras, fechas y hechos comprobables) y localizar todos los documentos primarios posibles que mencione o involucre el artículo (norma principal, anexos, resoluciones complementarias, cuadros o informes técnicos originales), contrastando el texto al pie de la letra.
7. **Vigencia temporal y contraste posterior (regla adicional)**: según la fecha de publicación de la nota (`publicado_segun_medio`), indagar activamente en **Tarea 1** y **Tarea 2** si entre esa fecha y el día actual salió otro artículo más reciente (del mismo medio o de otros medios curados) o un documento primario posterior (fe de erratas, modificatoria, nueva resolución o actualización estadística) que actualice o contradiga las cifras o afirmaciones de la nota original. Si existe una contraposición posterior, documentarla con fecha exacta y separar explícitamente lo vigente al momento de la nota analizada (sin cometer anacronismo) de la actualización o contradicción posterior.

## 2. Flujo de estados y comandos CLI (`scripts/antigravity-queue.ts`)

```text
candidata -> aprobada_por_humano -> verificada -> borrador -> auditado -> pendiente_humano -> publicado (solo humano)
Salidas laterales: sin_hallazgos | sin_base | fuente_no_localizada (pide URL en /admin sin archivar) | descartado_por_genero | necesita_humano | descartado
```

### Tarea 1 — Radar de verificación (diaria, mañana: 0 a 5 candidatas)
- Ejecutar `npx tsx scripts/antigravity-queue.ts outlets` para conocer medios curados (`feeds.json`), concentración 30d (< 40 %), temas cubiertos en los últimos 14 días y cola activa.
- No buscar errores: buscar afirmaciones verificables en política, economía, sociedad y salud. Antes de proponer, **localizar el documento primario original** accesible; si hay muro de pago, sin documento original, cobertura < 14 días o el medio supera 40 %, descartar y registrar motivo.
- Calcular puntaje `0–100` (`verificabilidad` 0–30, `relevancia_publica` 0–25, `riqueza_contraste` 0–20, `novedad` 0–15, `equilibrio` 0–10).
- Encolar con `npx tsx scripts/antigravity-queue.ts enqueue <lote.json>` (formato `{ "items": [...], "descartadas": [...] }`): deja `0..5` piezas en estado **`candidata`** (y registra las descartadas en `/admin`). **No redactar**; esperar aprobación humana (`aprobada_por_humano`).

### Tarea 2 — De la candidata aprobada al borrador (a demanda, solo `aprobada_por_humano` / cola aprobada)
- Consultar `npx tsx scripts/antigravity-queue.ts list` (excluye automáticamente `candidata`s no aprobadas) y `npx tsx scripts/antigravity-queue.ts show <id>`.
- **Pasada 1 (Verificación):** comprobar texto completo de pieza y norma/documento original; registrar `fuente_declarativa` si es comunicado; si la norma existe pero no se localizó su URL, devolver `veredicto: "fuente_no_localizada"` (NO archivar); si no existe fuente primaria, `sin_base`.
- **Pasada 2 (Redacción):** solo desde el libro validado (`informe` 450–800 pal. o `nota_breve` 230–380 pal., meta descripción completa `<= 155` chars sin autoelogios y `derecho_a_replica` si hay hallazgo `alta`).
- **Pasada 3 (Auto-auditoría adversarial):** objeciones de buena fe; los 6 puntajes `>= 8` y `objeciones_fuertes: []`.
- Validar en seco con `validate` y subir con `submit` (pasa a `pendiente_humano`).

### Tareas 3, 4, 5 y 6 (Operaciones de control sin modificar lo publicado)
- `npx tsx scripts/antigravity-queue.ts site-health [baseUrl]` (**Tarea 3**, semanal / pre-AdSense): auditoría de lectura sobre rutas, meta/OG, `/sobre` con **Israel Sarmiento** y **sarmientoisrael118@gmail.com**, concentración y piezas publicadas, proponiendo `slugsADespublicar` sin aplicarlos.
- `npx tsx scripts/antigravity-queue.ts vigia` (**Tarea 4**, diaria): revisa publicados en 30 días y propone avisos para `/correcciones` si el medio o la fuente cambiaron.
- `npx tsx scripts/antigravity-queue.ts balance` (**Tarea 5**, semanal): distribución 4 semanas y alerta por sesgo de selección (>85 % críticos).
- `npx tsx scripts/antigravity-queue.ts weekly-draft` (**Tarea 6**, viernes): deja borrador del resumen semanal en `pendiente_humano` con campo `"Para completar por el editor"` (sin enviar correos).
