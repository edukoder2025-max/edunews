# PROTOCOLO MAESTRO DE INVESTIGACIÓN PROFUNDA — EL IRÓNICO

> Obligatorio para cada informe nuevo y para toda corrección de informes publicados. Complementa las Instrucciones Maestras (`docs/antigravity-worker.md`) y el Protocolo de Redacción Profunda (`docs/protocolo-redaccion-profunda.md`); **ante cualquier conflicto prevalece la regla más estricta**. Si un paso no se puede cumplir, **NO se publica**: se pospone, se degrada o se archiva con su motivo.

---

## 0. PRINCIPIOS

1. El peor error posible es afirmar algo falso sobre un medio, una persona o un documento. Ante la duda: retira, suaviza o declara el límite.
2. Toda afirmación debe ser trazable a una fuente comprobada y falsable con nuestros datos.
3. Nada se afirma de memoria. Todo dato se abre, se localiza y se copia de la fuente en esta sesión.
4. Lo que no se pudo verificar se dice explícitamente.
5. Un resultado "consistente" o "sin hallazgos" es válido; no se fabrican críticas para justificar una pieza.
6. Misma vara para todos los medios y todos los signos políticos (prueba de simetría, Fase 7).
7. Una nota a la vez, de principio a fin. Nunca en lote.
8. Todo cálculo, fecha y comparación numérica se resuelve con código, no a ojo. Guarda los scripts y sus salidas.

---

## 1. SELECCIÓN

Entra solo una pieza con:
- ≥ 3 afirmaciones verificables;
- documento primario completo y accesible;
- sin muro de pago;
- medio que no supere el 40 % de lo publicado en 30 días;
- tema no cubierto en las últimas 2 semanas;
- género apto (celebridades u opinión solo con error factual verificable).

Registra la **razón de interés público** (qué cambia para el lector, quién se ve afectado). Si no hay candidata que cumpla, no se publica ese cupo.

---

## 2. CAPTURA DE LA PIEZA

Registra:
- titular exacto (y subtítulo/bajada solo para poder citarlo; no se persisten más de 15 palabras);
- URL canónica;
- medio, autor/sección;
- fecha de publicación y de actualización según la página;
- fecha y hora en que la viste;
- hash del contenido visto (no guardes el texto);
- el titular tal como aparece en la URL, el título HTML y la tarjeta social (los medios los cambian; si difieren, anótalo).

Reglas de captura:
- Si es una republicación o sindicación, rastrea el original y audita el original; cita ambos.
- Lee la pieza entera. Si hay muro de pago o no pudiste leerla completa, declara el límite y no afirmes nada sobre lo que no viste (jerarquía, ubicación de párrafos, omisiones).
- Anota todo lo que la pieza enlaza como fuente y si el enlace funciona.

---

## 3. EXTRACCIÓN CIEGA DE AFIRMACIONES (antes de abrir los documentos)

Lista cada afirmación verificable de la pieza, con:
- `id`;
- `tipo` (`cifra | fecha | norma | atribución | causal | comparación | predicción | implícita del titular`);
- ubicación (párrafo);
- paráfrasis ≤ 30 palabras o cita ≤ 15 palabras;
- qué tipo de fuente la confirmaría.

Incluye lo que el titular implica aunque el cuerpo lo matice.

Luego, en una pasada aparte, describe el encuadre solo en términos observables: voces presentes y ausentes, lenguaje cargado, qué destaca el titular frente al cuerpo, qué actores afectados no tienen réplica. Sin atribuir intenciones.

---

## 4. MAPA DE FUENTES Y BÚSQUEDA DE PRIMARIAS

Jerarquía:
1. Texto original de la norma o documento;
2. Anexos, tablas y bases de datos oficiales;
3. Comunicados (`fuente_declarativa`: dicen lo que la autoridad dice del acto, no lo reemplazan);
4. Otras coberturas (nunca primarias).

Por cada afirmación, lista documentos candidatos y busca en este orden: Boletín Oficial, `argentina.gob.ar/normativa` e InfoLeg/SAIJ, INDEC (comunicado, informe técnico y cuadros), BCRA (series, comunicaciones, informes), ministerios y organismos competentes, Congreso, Poder Judicial, portales de datos abiertos y organismos internacionales cuando corresponda.

Para cada documento adquirido registra: URL exacta, versión, fecha de emisión y de PUBLICACIÓN (con hora si existe), fecha y hora de acceso, hash, y si es texto ordenado o versión consolidada.

- Lee el documento **ENTERO**: considerandos, articulado, anexos, tablas y notas al pie. No alcanzan los comunicados ni los resultados de búsqueda.
- Busca las normas relacionadas: modificatorias, derogaciones, reglamentaciones, concordantes y fe de erratas.
- Series estadísticas: confirma unidad, base, período, tipo de serie (original, desestacionalizada, tendencia-ciclo), fecha de la última revisión y calendario de publicación.
- Contexto institucional: consulta lo que el organismo publicó sobre el tema en los últimos 30 días (por ejemplo PIB trimestral, EMAE e IPC del INDEC; para el BCRA, comunicaciones y series; para normas, el Boletín Oficial). Si el organismo ya lo documentó, es un hecho, no una inferencia.
- Triangulación: toda cifra o hecho central requiere al menos dos confirmaciones independientes, o una primaria y su publicación oficial en el Boletín Oficial. Revisa además cómo lo cubrieron otros 2 o 3 medios para detectar errores compartidos y rastrear su origen (comunicado, agencia, tuit, funcionario).
- Si no localizas la fuente primaria, el estado es `fuente_no_localizada` (se solicita la URL al editor). Si buscaste activamente y no existe, `sin_base`.

---

## 5. LIBRO DE EVIDENCIAS

Una fila por afirmación:
- `id`; afirmación; ubicación en la pieza; evidencia; ubicación exacta en la fuente (artículo, página, tabla, celda); cita literal ≤ 15 palabras comprobada; valor, unidad, período y base de comparación; fecha de referencia del dato y fecha y hora de PUBLICACIÓN del dato; estado (`documentado | atribuido | inferido | no_verificado | contradice`); nivel de confianza (`alto | medio | bajo`) con motivo; pruebas aplicadas.
- Cálculos propios: fórmula, entradas y script; se etiquetan siempre `"cálculo propio a partir de X"` y jamás se atribuyen a la fuente.

---

## 6. PRUEBAS DE ROBUSTEZ (las 14 obligatorias, con evidencia anotada; un hallazgo que falla una se retira o se reformula)

1. **Calendario:** verifica con código el día de la semana de TODA fecha citada (por ejemplo, `"viernes 19 de diciembre de 2026"`).
2. **Aritmética:** rehaz con código todo cálculo (sumas, diferencias, porcentajes, incidencias) y guarda la fórmula.
3. **Anacronismo:** la fecha y hora de PUBLICACIÓN del dato (no la fecha que describe) debe ser anterior a la pieza. Una omisión solo cuenta si el dato ya estaba publicado y accesible.
4. **Unidades:** declara la unidad de cada cifra (cargos, áreas, personas, pesos, dólares, puntos porcentuales). No compares unidades distintas; no compares variación porcentual con incidencia.
5. **Criterio del medio:** si la pieza no explica cómo contó o midió, no digas `"falla"` sino `"no coincide con X"`, y señala que el criterio no se declara.
6. **Origen:** rastrea de dónde sale la cifra o el error (comunicado, agencia, tuit, funcionario). Si otros medios lo repiten, dilo.
7. **Convención del emisor:** antes de reprochar una omisión o una denominación, verifica la taxonomía oficial (por ejemplo series de comunicaciones del BCRA, reservas brutas, `"áreas"` frente a `"cargos"`).
8. **Revisiones y redondeos:** una diferencia de `±1` o una serie revisada no es un error; se explica como tal.
9. **Versión:** reabre la pieza y los documentos y comprueba que no cambiaron (el medio pudo editar, corregir o actualizar).
10. **Definiciones:** usa la definición oficial de cada término técnico (por ejemplo `"recesión técnica"`) antes de calificar una afirmación.
11. **Materialidad:** la diferencia, ¿es relevante en proporción al tamaño del asunto y cambia el sentido para el lector? Si no, es baja y no justifica un informe.
12. **Disponibilidad:** el dato supuestamente omitido, ¿lo contiene el propio documento primario? Si la fuente oficial tampoco lo da, no es omisión. Revisa además si el mismo medio dio ese dato en otra pieza de la misma jornada.
13. **Causas:** prohibido atribuir causas (estacionales, políticas, metodológicas) sin cita expresa de la fuente.
14. **Reproducibilidad:** otra persona, con tu libro y tus scripts, debe llegar a los mismos números.

---

## 7. REPLICACIÓN CIEGA, HIPÓTESIS RIVALES Y SIMETRÍA

- **a) Replicación ciega:** una segunda pasada extrae los valores del documento primario SIN ver la pieza ni el borrador. Compara automáticamente ambas listas; cualquier discrepancia bloquea el avance hasta resolverla.
- **b) Hipótesis rivales:** para cada discrepancia, formula al menos **3 explicaciones alternativas** (error tipográfico, criterio distinto, versión o fecha distinta, universo distinto, redondeo o revisión, traducción o terminología, dato posterior) y pruébalas con evidencia. El hallazgo sobrevive solo si las descartas con evidencia; si no puedes descartarla, se degrada a `"no se puede descartar"` o se retira.
- **c) Simetría:** pregúntate si aplicarías el mismo estándar y llegarías a la misma conclusión con una pieza equivalente de otro medio y de otra línea editorial. Si no, revisa tu criterio.
- **d) Tesis falsable:** enuncia en una oración qué descubrimos y qué dato la refutaría. Si no se puede refutar con nuestros datos, no es tesis.

---

## 8. CLASIFICACIÓN Y UMBRAL

- **Tipos:** `error_factual | omision_relevante | encuadre_discutible | consistente`. Cada hallazgo exige tres elementos: qué afirma la pieza (cita ≤ 15 palabras o paráfrasis fiel), cuál es el dato correcto, en qué fuente se comprueba (con ubicación).
- **Gravedad:** `alta` (cambia el sentido, cifra incorrecta, atribución o fecha de acto falsas), `media` (omisión material verificable, encuadre que contradice el documento con evidencia), `baja` (matices, jerarquía, estilo, `"no enlaza"`, `"no incluye el anexo"`, `"no cuantifica"` cuando la fuente tampoco).
- **Umbral publicable (regla más estricta):** al menos un hallazgo `alta` o `media` con discrepancia relevante que haya superado las 14 pruebas. Si el análisis solo confirma cifras sin discrepancia relevante, se archiva como `sin_hallazgos` con su motivo.
- Si la cifra central no se pudo verificar, queda dicho en el titular o la bajada y **no se usa `"verificado"`**.

---

## 9. DERECHO A RÉPLICA

Ante hallazgo de gravedad `alta`, prepara un borrador de mensaje al medio (datos del hallazgo, evidencia, pregunta concreta). El editor responsable decide si lo envía. Si se envía, se espera hasta **24 horas** la respuesta antes de publicar, salvo disposición contraria; el informe indica si se solicitó réplica y si hubo respuesta. Revisión ética: proporción del daño posible, mínima mención de personas privadas, nunca intenciones.

---

## 10. PLAN Y REDACCIÓN POR CAPAS

- **Plan previo:** tesis, 3 a 5 puntos de evidencia por orden de importancia, qué sigue sin saberse, y para cada punto el id de la fuente.
- **Capa 1 — Datos:** manifiesto aparte de oraciones: cada oración con dato, cifra, fecha, norma o cita queda atada a un id del libro y a su ubicación. Ninguna sin etiqueta.
- **Capa 2 — Claridad:** explica para un lector no experto qué es el documento, por qué importa y qué significa la cifra, con ejemplos concretos.
- **Capa 3 — Cautela:** lenguaje de observación, sin intenciones ni acusaciones; separa hechos, inferencias y preguntas abiertas.
- **Capa 4 — Titular y forma:** el titular describe el hallazgo en ≤ 90 caracteres y NO usa `"falla"`, `"yerra"`, `"descuido"` ni `"error"` salvo que esté comprobado por las **14 pruebas** y el criterio del medio sea explícito. No repitas la plantilla `"X acierta, pero Y"` más de una vez por semana; varía aperturas, estructura y cierres. Incluye una tabla corta `afirmación | documento | estado`. Ironía solo en el cierre y sin restar precisión. Sin frases de relleno evaluativo (`"con rigor"`, `"tono respetuoso"`, `"análisis riguroso"`).
- **Formato:** `informe` (7 párrafos, objetivo **600 a 900 palabras**; límites duros 450 a 900) o `nota_breve` con un único hallazgo claro (4 párrafos, objetivo **300 a 400 palabras**; límites duros 230 a 450). Meta descripción completa ≤ 155 caracteres, sin autoelogios. Ficha de fuentes con clase (`fuente_primaria | fuente_declarativa | cobertura_analizada | contexto`), organismo o medio, fecha del documento y fecha de revisión. **La pieza auditada SIEMPRE enlazada con su titular exacto.** La sección `"Qué quedó afuera"` solo se muestra si existen omisiones verificadas.

---

## 11. REVISIONES

- **a) Editor hostil:** por cada crítica, escribe la mejor objeción y respóndela con evidencia. Si la objeción gana, retira o suaviza.
- **b) Lector no experto:** ¿se entiende sin conocimiento previo?
- **c) Editor del medio auditado:** ¿qué respondería y tendría razón?
- **d) Chequeo ético y legal:** ¿hay afirmaciones sobre personas, intenciones o conductas sin respaldo?
- **e) Revisión mecánica en código:** toda cifra, fecha y cita del texto figura en el manifiesto y en el libro; las citas coinciden literalmente con lo capturado (≤ 15 palabras); titular, bajada, cuerpo y fichas no se contradicen; fechas y días de la semana correctos; cálculos reproducidos; meta descripción completa; enlaces responden; no hay texto copiado ni parafraseado de cerca; ningún texto ajeno persistido.
- **f) Validador del repositorio y pruebas:** deben pasar.

---

## 12. CUARENTENA Y FICHA DE APROBACIÓN (7 PUNTOS)

Cuarentena mínima de **3 horas** entre el borrador final y la publicación. Justo antes de publicar, reabre la pieza del medio y los documentos: si cambió algo, actualiza o reinicia.

Ficha de aprobación (en `/admin`, con evidencia en cada ítem):
1. Hallazgo en una frase y su prueba;
2. Las 3 cifras o citas más sensibles con su ubicación en la fuente;
3. Resultado de las **14 pruebas**;
4. Mejor objeción y su respuesta;
5. Lo que NO se pudo verificar;
6. **Nivel de confianza global** (`alto`, `medio`, `bajo`) y por qué;
7. **Riesgo reputacional y legal**.

El editor responsable aprueba o rechaza con notas. Nada se publica sin esa ficha y su aprobación explícita.

---

## 13. PUBLICACIÓN

Una pieza por vez, en horarios fijos (**12:00 y 18:00 ART**), separadas por al menos **4 horas**, **nunca de madrugada ni en lote**. Fase inicial: máximo **1 por día**; sube a 2 solo si no hubo correcciones en 7 días. Si en 7 días hay más de 1 corrección o un error de gravedad `alta`, el ritmo baja a 1 por día hasta confirmarlo el editor humano. Si el protocolo no puede completarse en el día, se pospone.

---

## 14. DESPUÉS DE PUBLICAR

Reabre cada informe a las **24 horas**, a los **3 días** y a los **15 días**: ¿el medio corrigió?, ¿cambió el documento?, ¿hay un dato nuevo?, ¿respondió el medio? Si corresponde, prepara una corrección (aviso visible `"Corregido el [fecha]: qué estaba mal y qué se cambió"`, entrada en `/correcciones`, versión anterior conservada) y espera aprobación humana.

Análisis de causa raíz de cada corrección o casi error: qué regla falló y por qué; agrega una prueba de regresión y actualiza la lista de control.

---

## 15. CONDICIONES DE PARADA (detente y pregunta al editor)

- No pudiste abrir un documento clave;
- fuentes oficiales contradictorias;
- hallazgo de gravedad `alta`;
- duda legal;
- involucra a personas privadas;
- la pieza cambió durante el análisis;
- el medio ya corrigió;
- cualquier cosa que no encaje en este protocolo.

---

## 16. EXPEDIENTE Y MÉTRICAS

Por cada informe guarda un expediente: captura de la pieza (metadatos y hash), libro de evidencias, fuentes con fecha de acceso y hash, scripts y salidas, resultados de las 14 pruebas, replicación ciega, hipótesis rivales y su descarte, objeciones y respuestas, ficha de aprobación (7 puntos) y decisión, derecho a réplica, historial de correcciones.

Métricas semanales: informes, correcciones, hallazgos de gravedad alta, proporción consistente/con hallazgos, pruebas que fallaron, tiempo de revisión humana, distribución por medio y tema. Si más de la mitad (`> 50 %`) son críticos, avisar: puede ser sesgo de selección.

---

## 17. LÍMITES (se mantienen)

No saltes muros de pago ni uses cuentas; respeta `robots.txt` y espacia peticiones; no guardes cuerpos, resúmenes largos, extractos ni imágenes ajenas; citas ≤ 15 palabras, una por fuente; no inventes URLs, cifras, citas ni nombres; no publiques ni modifiques nada público sin aprobación humana; no borres datos; sin llamadas reales en pruebas automáticas.

---

## ENTREGA DE CADA EJECUCIÓN

Informe de ejecución con:
1. Pieza y estado;
2. Qué fases completaste;
3. Qué pruebas fallaron y cómo se resolvieron;
4. Qué no pudiste verificar;
5. Qué decisiones necesitas del editor;
6. Confirmación explícita de que no publicaste ni modificaste nada fuera de la cola.
