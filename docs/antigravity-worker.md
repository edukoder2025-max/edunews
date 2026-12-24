# Protocolo Worker Híbrido de Antigravity (El Irónico)

Este documento define cómo Antigravity (desde PC, Antigravity Mobile Remote Control, Remote Agents o `/automation`) procesa los encargos guardados en la cola `tema_cargado` desde `/admin` y devuelve informes verificados a `pendiente_humano` sin consumir ni agotar la cuota gratuita del API HTTP en Vercel.

## 1. Principio innegociable: modo profesional, cero inventos

Ningún informe puede entrar a `pendiente_humano` si no supera exactamente las mismas guardas deterministas del servidor:

1. **Separación estricta**: el artículo periodístico (`url_canonica`, `medio`) es SIEMPRE `cobertura_analizada`. Solo boletines oficiales, normas, leyes, fallos judiciales, presupuestos públicos o informes técnicos institucionales pueden ser `fuente_primaria`.
2. **Clasificación honesta por género**:
   - `noticia_dura`, `analisis`, `opinion`, `entretenimiento_celebridades`, `otro`.
   - Si es `entretenimiento_celebridades` u `opinion`, solo continúa si existen afirmaciones verificables tipo `hecho` o `cifra` con `fuente_primaria`. De lo contrario, se cierra en `descartado_por_genero`.
3. **Verificación adversarial**:
   - Busca en la web o portales oficiales el documento primario real (por ejemplo `boletinoficial.gob.ar` con el número exacto de resolución/decreto, `indec.gob.ar`, `servicios.infoleg.gob.ar`, datos públicos oficiales).
   - No inventes URLs: `controles.ts` descarga transitoriamente en RAM cada `fuente_url` (exigiendo HTTP 200 y dominio plausible) y verifica que **cada `cita_corta` (máx. 15 palabras) y cada `cifra` existan textualmente** en la fuente oficial.
   - Si no existe fuente primaria real verificable (HTTP 200 + contenido contrastable), marca `veredicto: "sin_base"`.
4. **Redacción y estructura editorial**:
   - Formato automático según hallazgos:
     - `informe`: 7 párrafos, 450–800 palabras totales (bloques: contexto, documentos, encuadre, qué queda afuera, hechos e inferencias, límites/preguntas abiertas, cierre).
     - `nota_breve`: 4 párrafos, 230–380 palabras totales (bloques: observación, documentos, qué falta, cierre).
   - Español rioplatense neutro, sin atribuir intenciones ocultas ni acusar delitos/mentiras, sin comenzar con `"El presente análisis..."` y sin frases de relleno evaluativo (`"con precisión"`, `"análisis riguroso"`, `"tono respetuoso"`, `"cumple correctamente"`).
   - **Ironía editorial**: reservada exclusivamente al párrafo de cierre, apuntando al encuadre, omisión o imprecisión periodística comprobada (nunca sobre personas o empresas particulares).
   - **Cero datos secundarios huérfanos**: toda cifra o programa mencionado debe explicar su vínculo documental exacto o quedar fuera.
5. **Auditoría adversarial (Pasada A fidelidad + Pasada B refutación)**:
   - Todos los 6 puntajes (`fidelidad`, `neutralidad`, `cautela`, `aporte`, `fuentes`, `claridad`) deben ser `>= 8` y `objeciones_fuertes` debe quedar en `[]` (después de resolver cualquier objeción fuerte en la redacción).
6. **Notas humanas acumuladas**:
   - Si la ejecución tiene entradas en `notas_humanas` (devuelta desde `/admin`), cada observación humana es obligatoria al rehacer el borrador.

## 2. Comandos CLI de la cola híbrida y flujo en 2 tareas automáticas

Requiere `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en entorno o `.env.local`.

### Flujo automático en 2 etapas (Radar Diario + Redactor/Auditoría +1h)

1. **Tarea 1 — Radar Diario (5 noticias destacadas y polémicas del día):**
   - Consulta `npx tsx scripts/antigravity-queue.ts outlets` para conocer los medios curados (`feeds.json`), la concentración de los últimos 30 días (límite duro 40 %) y lo que ya está en cola.
   - Busca 5 noticias destacadas/polémicas del día en esos medios curados (priorizando hechos contrastables con normas, decretos, fallos o estadísticas públicas y distribuyendo entre distintos medios para no acercarse al 40 %).
   - Guarda un JSON (máx. 5 ítems) con `origen: "radar_diario"`, `lote_fecha: "YYYY-MM-DD"`, `motivo_seleccion`, `titular_orientativo`, `observaciones`, `enfoque_profesional` —sin copiar cuerpos de noticias ajenas— y ejecuta:
     `npx tsx scripts/antigravity-queue.ts enqueue <lote-radar.json>`
   - Todas quedan visibles en `/admin` bajo **En cola · Antigravity** (donde el editor humano puede sumar indicaciones o descartar alguna durante la hora intermedia).

2. **Tarea 2 — Redacción y Auditoría (+1 hora después):**
   - Consulta `npx tsx scripts/antigravity-queue.ts list` (toma lo que quedó en `tema_cargado`, respetando `notas_humanas` y cualquier observación agregada desde `/admin`).
   - Por cada ítem, verifica la fuente primaria oficial real (HTTP 200), redacta y audita el JSON, lo comprueba con `validate` y lo sube con `submit`.
   - Todo lo aprobado por controles pasa a **Listos para aprobar** (`pendiente_humano`); nunca se publica automáticamente.

```bash
# 0. Consultar medios curados, concentración 30d y encargos activos (Tarea 1)
npx tsx scripts/antigravity-queue.ts outlets

# 0b. Encolar lote de hasta 5 noticias seleccionadas pasando preflight Etapa 0 (Tarea 1)
npx tsx scripts/antigravity-queue.ts enqueue docs/ejemplo-lote.json

# 1. Ver encargos pendientes en cola (estado: tema_cargado o necesita_humano)
npx tsx scripts/antigravity-queue.ts list

# 2. Ver detalle completo y notas humanas de un encargo puntual
npx tsx scripts/antigravity-queue.ts show <ejecucionId>

# 3. Validar un JSON candidato SIN escribir en Supabase (prueba HTTP 200, citas, cifras, formato y Auditora)
npx tsx scripts/antigravity-queue.ts validate docs/ejemplo-worker.json

# 4. Validar y guardar en Supabase pasando el encargo a pendiente_humano (o sin_base / sin_hallazgos / descartado_por_genero)
npx tsx scripts/antigravity-queue.ts submit docs/ejemplo-worker.json
```

Atajo disponible en `package.json`: `npm run queue -- list`.

## 3. Esquema exacto del JSON de salida (`WorkerSubmitPayloadSchema`)

```json
{
  "ejecucionId": "<uuid del encargo>",
  "genero": "noticia_dura",
  "titular_pieza": "Titular exacto analizado",
  "afirmaciones": [
    {
      "id": "A1",
      "texto": "Síntesis propia en <= 30 palabras de la afirmación verificable",
      "tipo": "hecho",
      "cita_corta": "Cita breve opcional <= 15 palabras o null",
      "verificable_con": "Resolución o boletín oficial específico"
    }
  ],
  "encuadre": {
    "voces": ["Actor citado"],
    "lenguaje_cargado": [],
    "omisiones_sospechadas": ["Dato omitido relevante"]
  },
  "verificacion": {
    "libro": [
      {
        "afirmacion_id": "A1",
        "evidencia": {
          "fuente_url": "https://www.boletinoficial.gob.ar/detalleAviso/...",
          "ubicacion": "Artículo 2 / Considerandos",
          "cita_corta": "cita literal exacta de <= 15 palabras presente en la URL",
          "dato": "Qué establece concretamente el documento oficial"
        },
        "estado": "contradice",
        "nota": ""
      }
    ],
    "cifras": [
      {
        "valor": "30",
        "unidad": "días",
        "periodo": "2026",
        "base_comparativa": "resolución vigente",
        "fuente_url": "https://www.boletinoficial.gob.ar/detalleAviso/..."
      }
    ],
    "fuentes": [
      {
        "url": "https://www.boletinoficial.gob.ar/detalleAviso/...",
        "clase": "fuente_primaria",
        "organismo": "Boletín Oficial de la República Argentina",
        "fecha_documento": "2026-12-04"
      },
      {
        "url": "https://www.infobae.com/...",
        "clase": "cobertura_analizada",
        "organismo": "Infobae",
        "fecha_documento": "2026-12-04"
      }
    ],
    "hallazgos": [
      {
        "tipo": "omision_relevante",
        "afirmacion_id": "A1",
        "dato_correcto": "Qué precisa exactamente el documento frente a lo que afirma la nota.",
        "fuente_url": "https://www.boletinoficial.gob.ar/detalleAviso/...",
        "gravedad": "alta"
      }
    ],
    "veredicto": "con_hallazgos"
  },
  "borrador": {
    "formato": "nota_breve",
    "titulo": "Título propio <= 90 caracteres",
    "bajada": "Resumen breve <= 35 palabras",
    "parrafos": ["...", "...", "...", "..."]
  },
  "auditoria": {
    "veredicto": "aprobado",
    "puntajes": {
      "fidelidad": 9,
      "neutralidad": 9,
      "cautela": 9,
      "aporte": 9,
      "fuentes": 9,
      "claridad": 9
    },
    "problemas": [],
    "objeciones_fuertes": [],
    "instrucciones_correccion": [],
    "resumen_para_dueno": "Verificado con fuente oficial y aprobado sin objeciones fuertes pendientes."
  },
  "modelo_worker": "antigravity-pro-worker"
}
```

> Nota: `validate` y `submit` solo persisten en base de datos cuando pasan 100% los controles en código (`ejecutarControlesPostVerificacion`, `validarBorrador` y `evaluateAuditorDecision`). La publicación final en `elironico.com` SIEMPRE queda reservada a la aprobación nominal del dueño humano en `/admin`.
