# Protocolo de Redacción Profunda — El Irónico

> Complementa las Instrucciones Maestras (`docs/antigravity-worker.md`) y queda integrado bajo el **[Protocolo Maestro de Investigación Profunda](./protocolo-maestro-investigacion-profunda.md)** (17 secciones, 14 pruebas de robustez y ficha de aprobación de 7 puntos). **En caso de conflicto, prevalece siempre la regla más estricta.**

---

## PRINCIPIO

Una nota a la vez, de principio a fin, antes de empezar la siguiente. Nunca se publican dos piezas al mismo tiempo ni en lote. Si el material no cumple el protocolo, se publica menos: calidad sobre cantidad.

---

## RITMO Y COMPUERTAS

- **Objetivo:** hasta **2 informes por día** en horarios fijos (**12:00 y 18:00 ART**), separados por al menos **4 horas**.
- **Fase inicial (2 semanas):** máximo **1 por día**.
- **Regla de bajada automática:** si en 7 días hay **más de 1 corrección** o **cualquier error de gravedad alta** en una pieza publicada, el ritmo baja automáticamente a **1 por día** hasta que pasen **7 días sin correcciones** y exista confirmación explícita del editor responsable (**Israel Sarmiento**).
- **Sesión diaria de aprobación:** las aprobaciones humanas se piden en una sola sesión al día. Cada pieza llega con una **ficha de aprobación de 5 puntos** (ver FASE 7). Nada se publica sin esa ficha.

---

## FASE 0 — SELECCIÓN

Solo pasan piezas con:
1. Al menos **3 afirmaciones verificables**.
2. Un **documento primario completo y accesible**.
3. **Sin muro de pago**.
4. **Sin concentración mayor al 40 %** en un medio (ventana de 30 días).

Si no hay candidata que cumpla, no se publica ese cupo.

---

## FASE 1 — LECTURA EN DOS PASADAS DE LA PIEZA

- **Pasada 1 (afirmaciones):** extrae las afirmaciones verificables **ANTES** de abrir el documento primario, para no condicionarte. Registra versión vista (fecha y hora), el **hash SHA-256 del titular** (no guardes el texto completo del artículo) y las citas `≤ 15 palabras` que usarás.
- **Pasada 2 (encuadre):** voces que aparecen y las que faltan, lenguaje cargado, qué destaca el titular frente al cuerpo. Solo describes lo observable.

---

## FASE 2 — LECTURA COMPLETA DEL DOCUMENTO PRIMARIO

- Lee el documento **ENTERO**, incluidos considerandos, artículos y anexos. No alcanzan los resultados de búsqueda ni los comunicados.
- Para cada afirmación: ubicación exacta (artículo, página, tabla), cita `≤ 15 palabras` comprobada, estado (`documentado | atribuido | inferido | no_verificado | contradice`).
- Si hay un anexo que no pudiste abrir, intenta verificar los totales en el texto principal. Si no puedes verificar la cifra central, queda dicho en el titular o la bajada y **no se usa "verificado"**.

---

## FASE 3 — PRUEBAS DE ROBUSTEZ DEL HALLAZGO (obligatorias, con evidencia anotada)

Un hallazgo solo pasa si supera estas **diez pruebas**:

1. **Calendario:** verifica con código el día de la semana de **TODA** fecha citada (por ejemplo, `"viernes 19 de diciembre de 2026"`).
2. **Aritmética:** rehaz con código **TODOS** los cálculos (diferencias, porcentajes, sumas) y registra la fórmula.
3. **Anacronismo:** la fecha y hora de **PUBLICACIÓN** del dato (no la fecha que el dato describe) debe ser anterior a la pieza.
4. **Unidades:** declara la unidad de cada cifra; si difieren, no hay contradicción.
5. **Criterio del medio:** si la pieza no explica cómo contó o midió, no digas `"falla"`; di `"no coincide con X"` y explica que el criterio no se declara.
6. **Origen:** rastrea de dónde salió la cifra o el error (comunicado, agencia, tuit). Si otros medios lo repiten, dilo y señala el origen.
7. **Convención:** antes de reprochar una omisión o una denominación, verifica la convención o taxonomía del emisor (por ejemplo, series de comunicaciones del BCRA, reservas brutas).
8. **Revisiones:** considera revisiones de series y redondeos (`±1`) como tales; no son discrepancias.
9. **Explicación inocente:** escribe la mejor explicación alternativa. Si es razonable y no puedes descartarla, el hallazgo se degrada a `"matiz"` o se retira.
10. **Relevancia:** ¿cambia el sentido para el lector? Si no, es de gravedad baja y no justifica un informe.

Los hallazgos que fallan una prueba se retiran o se reformulan con lo que sí está comprobado.

---

## FASE 4 — PLAN DE REDACCIÓN (antes de escribir una línea)

Arma un esquema con:
- Tesis de una oración (qué descubrimos).
- 3 a 5 puntos de evidencia ordenados por importancia.
- Qué sigue sin saberse.
- Para cada punto, el ID/URL de la fuente.

Rechaza tesis que no sean falsables con tus propios datos.

---

## FASE 5 — REDACCIÓN POR CAPAS

- **Capa 1 — Estructura y datos:** escribe cada oración que contenga un dato con su etiqueta de fuente en un manifiesto aparte (`oración → id de fuente → ubicación`). Ninguna oración con cifra, fecha, norma o cita queda sin etiqueta.
- **Capa 2 — Claridad:** explica para un lector no experto: qué es el documento, por qué importa, qué significa la cifra. Ejemplos concretos antes que adjetivos.
- **Capa 3 — Tono y cautela:** lenguaje de observación, sin intenciones ni acusaciones; separa hechos, inferencias y preguntas abiertas.
- **Capa 4 — Titular y bajada:**
  - El titular describe el hallazgo en `≤ 90 caracteres`.
  - **NO usa `"falla"`, `"yerra"`, `"descuido"` ni `"error"`** salvo que el error esté comprobado por las 10 pruebas **y** el criterio del medio sea explícito.
  - **Prohibido el patrón `"X acierta, pero…"` más de una vez por semana.**
  - Varía la apertura y la estructura: no repitas fórmulas de cierre ni de método.
- **Estructura recomendada (variable según el caso):** qué dijo la pieza → qué dice el documento → dónde se separan → por qué importa → qué no sabemos.
- **Tabla corta obligatoria:** incluye una tabla corta `afirmación | documento | estado` para que el lector contraste rápido.
- **Longitud:** **600 a 900 palabras** para un `informe`; **300 a 400 palabras** para una `nota_breve` con un único hallazgo claro.
- **Ironía:** solo en el cierre y solo si no resta precisión.

---

## FASE 6 — REVISIÓN ADVERSARIAL Y MECÁNICA

- **a) Lector hostil:** por cada afirmación crítica, escribe la mejor objeción y respóndela con evidencia; si la objeción gana, retira o suaviza.
- **b) Chequeo mecánico con código:** todas las cifras, fechas y citas del texto aparecen en el manifiesto y en el libro; el resumen, el titular y el cuerpo no se contradicen; la meta descripción está completa y tiene `≤ 155 caracteres`; no hay frases de relleno evaluativo; los enlaces responden.
- **c) Validador del repositorio y pruebas:** deben pasar (`npm test` / `validate`).
- **d) Derecho a réplica:** si hay hallazgo de gravedad alta, prepara el borrador de derecho a réplica (el editor humano decide si lo envía).

---

## FASE 7 — CUARENTENA Y FICHA DE APROBACIÓN

- **Cuarentena mínima de 3 horas** entre el borrador final y la publicación.
- **Reapertura previa a publicar:** justo antes de publicar, reabre la pieza del medio y el documento primario para detectar ediciones o correcciones y actualiza si cambió algo.
- **Ficha de aprobación de 5 puntos** (visible en `/admin`, cada ítem con evidencia):
  1. Hallazgo en una frase y su prueba.
  2. Las 3 cifras o citas más sensibles con su ubicación en la fuente.
  3. Resultado de las 10 pruebas de robustez.
  4. Mejor objeción y su respuesta.
  5. Lo que NO se pudo verificar.

El editor responsable aprueba o rechaza con notas.

---

## FASE 8 — DESPUÉS DE PUBLICAR

Registra el seguimiento: ¿el medio corrigió? ¿cambió el documento? Tarea de vigía diaria (Tarea 4). Cualquier corrección se documenta en `/correcciones` y se suma al contador de la regla de bajada.

---

## MÉTRICAS SEMANALES (en el reporte de la Tarea 5)

El reporte semanal debe incluir:
- Informes publicados.
- Correcciones registradas (ventana y últimos 7 días, para la regla de bajada).
- Proporción `"consistente"` frente a `"con hallazgos"`.
- Hallazgos de gravedad alta.
- Informes que fallaron una prueba de robustez.
- Tiempo medio de revisión del editor.
- Distribución por medio (regla `≤ 40 %`).
- **Alerta de sesgo de selección:** si **más de la mitad (> 50 %)** de los informes son críticos, avisa: puede ser sesgo de selección.

---

## REGLAS DE ORO Y REGLAS ADICIONALES ESTRICTAS

- Una afirmación, una fuente comprobada.
- No hay hallazgo sin las tres cosas: qué dijo la pieza, cuál es el dato correcto, dónde se comprueba.
- Lo que no se puede verificar se dice.
- Preferible no publicar a publicar con un error.
- **Pieza auditada obligatoria en ficha de fuentes y cotejo textual:** no se audita una pieza sin enlazarla en la ficha de fuentes (`URL`, `medio`, `fecha`, `titular exacto`). El titular y toda cita de la pieza se comprueban textualmente; si no coinciden con la versión vista, se corrige o se retira.
- **Hecho oficial vs. inferencia:** antes de llamar `"inferencia"` a algo, consultar la fuente oficial específica; si el organismo ya lo documentó (por ejemplo, el PIB para una recesión técnica), es un **hecho**, no una inferencia.
- **Incidencias para "lideraron las bajas":** para juzgar `"lideraron las bajas"` (o aportes sectoriales), usar **incidencias** (p.p.), no variaciones porcentuales simples; declarar siempre la unidad.
- **Cero atribución causal sin fuente:** prohibido atribuir causas (estacionales, metodológicas, técnicas) sin cita expresa de la fuente.
- **Confirmar cifras sin discrepancia relevante → `sin_hallazgos`:** si el informe solo confirma cifras sin ninguna discrepancia relevante, no es un informe: se archiva como `sin_hallazgos`.
- **Sección "Qué quedó afuera" condicionada:** la sección `"Qué quedó afuera"` solo se muestra cuando existen omisiones verificadas.

---

## Cumplimiento técnico en el repositorio

| Regla del protocolo | Módulo que la hace cumplir |
| --- | --- |
| Ritmo (1/día fase inicial, hasta 2/día 12:00/18:00 ART con ≥ 4 h), cuarentena ≥ 3 h y regla de bajada automática | `src/lib/editorial-cadence.ts`, `src/lib/pipeline/orchestrator.ts`, `src/lib/editorial-publish-guard.ts` |
| Longitud (600–900 / 300–400 pal.), titulares sin `falla`/`yerra`/`descuido`/`error`, límite semanal `"X acierta, pero…"`, incidencias en `"lideraron las bajas"` y prohibición de causas sin fuente | `src/lib/editorial-validator.ts` |
| Enlace obligatorio de pieza auditada (`cobertura_analizada` con URL, medio, fecha y titular exacto), cotejo textual de titular/citas y archivo `sin_hallazgos` si solo confirma cifras | `src/lib/pipeline/controles.ts`, `src/lib/pipeline/worker-submit.ts`, `src/lib/editorial-publish-guard.ts`, `src/lib/pipeline/supabase-repo.ts` |
| Esquemas de 10 pruebas de robustez, manifiesto Capa 1, tabla corta `afirmación \| documento \| estado` y ficha de aprobación de 5 puntos | `src/lib/pipeline/schemas.ts`, `src/lib/pipeline/worker-submit.ts` |
| Sección `"Qué quedó afuera"` visible solo con omisiones verificadas y ficha de fuentes completa | `src/lib/public-reports.ts`, `src/app/page.tsx`, `src/app/informes/[fecha]/page.tsx` |
| Vista móvil/web de Ficha de Aprobación (5 puntos), cuarentena de 3 h y tabla corta en `/admin` → **Listos** | `src/components/admin-pipeline-workspace.tsx` |
| Métricas semanales + alerta de sesgo `> 50 %` + estado de regla de bajada | `src/lib/editorial-operations.ts` |
