// editorial-validator.ts — sin dependencias. Valida un borrador contra las reglas editoriales y de género.

export type Formato = 'informe' | 'nota_breve';
export type Genero = 'noticia_dura' | 'reportaje' | 'entrevista' | 'opinion' | 'gacetilla';

export interface FilaContrasteValidar {
  dimension: string;
  lo_que_dice_el_medio?: string;
  medio?: string;
  evidencia: string;
}

export interface Borrador {
  formato: Formato;
  genero?: Genero;
  titulo: string;
  bajada: string;
  parrafos: string[]; // en el orden de los bloques definidos en REGLAS
  tabla_contraste?: FilaContrasteValidar[];
}

export interface NotasParaValidar {
  genero?: Genero;
  actoresClave?: string[];
  mediosAnalizados?: string[];
  citas: { texto: string; url: string }[]; // citas cargadas por el editor (<= 15 palabras)
  textoNotas: string; // observaciones + cifras + "qué falta" + fechas de fuentes + actores, todo en un solo texto
}

interface Rango {
  min: number;
  max: number;
}

export const REGLAS: Record<Formato, {
  bloques: string[];
  porParrafo: Rango[];
  total: Rango;
}> = {
  informe: {
    bloques: ['contexto', 'documentos', 'encuadre', 'omisiones', 'hechos_vs_inferencias', 'limites', 'cierre'],
    porParrafo: [
      { min: 60, max: 110 },
      { min: 90, max: 150 },
      { min: 90, max: 150 },
      { min: 80, max: 140 },
      { min: 50, max: 110 },
      { min: 40, max: 90 },
      { min: 30, max: 80 },
    ],
    total: { min: 450, max: 800 },
  },
  nota_breve: {
    bloques: ['observacion', 'documentos', 'falta', 'cierre'],
    porParrafo: [
      { min: 50, max: 90 },
      { min: 70, max: 120 },
      { min: 50, max: 100 },
      { min: 25, max: 60 },
    ],
    total: { min: 230, max: 380 },
  },
};

export const BLOQUE_ETIQUETAS: Record<string, string> = {
  contexto: 'Contexto',
  observacion: 'Observación',
  documentos: 'Qué muestran los documentos',
  encuadre: 'Cómo lo encuadra la cobertura',
  omisiones: 'Qué queda afuera',
  falta: 'Qué queda afuera',
  hechos_vs_inferencias: 'Hechos e inferencias',
  limites: 'Preguntas abiertas y límites',
  cierre: 'Cierre editorial',
};

export const CHECKLIST_EDITOR: readonly string[] = [
  'Regla 0: ¿Leí la pieza completa (~150+ palabras útiles, sin paywall ni corte)?',
  'Paso 1: ¿Clasifiqué el género correcto antes de auditar y excluí lo que no corresponde exigir?',
  '¿Separé el medio analizado (cobertura_analizada) de las fuentes primarias externas?',
  '¿Nombré explícitamente a las personas, empresas y organismos (sin vaguedades)?',
  '¿Cada cifra del texto y de la tabla de contraste está respaldada en mis notas?',
  '¿Cada cita tiene hasta 15 palabras, sin modificar y con enlace?',
  '¿Separé hechos de inferencias sin atribuir intenciones?',
  '¿La etiqueta editorial es honesta (Informe verificado solo si hay fuente primaria externa; Nota breve si no la hay)?',
  '¿Pasó el validador sin errores y el cierre lleva mi firma?',
];

export const FRASES_PROHIBIDAS: RegExp[] = [
  /pendiente de revisi[oó]n/i,
  /auditor[ií]a (humana|directa)/i,
  /se limitan exclusivamente al registro/i,
  /carecer de acceso al cuerpo/i,
  /no aporta en esta etapa/i,
  /se(ñ|n)al rss/i,
  /como (modelo|ia|inteligencia artificial)/i,
];

export const ATRIBUCION_DE_INTENCION: RegExp[] = [
  /\b(quiere|busca|pretende) (manipular|enga(ñ|n)ar|confundir)/i,
  /\b(miente|mienten|enga(ñ|n)a|enga(ñ|n)an)\b/i,
  /\bcorrupt[oa]s?\b/i,
  /\bpropaganda\b/i,
  /\b(dicta(?:r|n|ndo)?|emite|imparte)\s+condenas?\s+morales?\b/i,
  /\bcondena\s+moral\b/i,
  /\bjuzga(?:r|ndo)?\s+moralmente\b/i,
  /\b(busca|pretende|intenta)\s+(adoctrinar|moralizar|desprestigiar)\b/i,
];

export const APERTURAS_PROHIBIDAS: RegExp[] = [/^\s*el presente an[aá]lisis/i];

const CRITICAS_PROHIBIDAS_ENTREVISTA: RegExp[] = [
  /\b(una sola visi[oó]n|una sola fuente|una [uú]nica voz|solo recoge una voz|falta de contraparte|ausencia de contraparte|sin contracara|no incluye otras voces|falta de otras voces|sin contraste de voces|visi[oó]n unilateral|relato [uú]nico)\b/i,
  /\b(?:omite|omiten|sin incluir) (?:la|las) versi[oó]n(?:es)? (?:oficial|institucional|de las empresas|de los actores)\b/i,
];

const CRITICAS_PROHIBIDAS_OPINION: RegExp[] = [
  /\b(falta de neutralidad|sin equilibrio de voces|deber[ií]a ser neutral|exige imparcialidad)\b/i,
];

const CRITICAS_PROHIBIDAS_NOTICIA_DURA: RegExp[] = [
  /\b(falta de an[aá]lisis hist[oó]rico extenso|ausencia de contexto hist[oó]rico profundo|debi[oó] incluir una investigaci[oó]n profunda)\b/i,
];

const CRITICAS_PROHIBIDAS_GACETILLA: RegExp[] = [
  /\b(no cumple est[aá]ndares de investigaci[oó]n period[ií]stica|falta de investigaci[oó]n profunda)\b/i,
];

const FRASES_VAGAS_ACTORES: RegExp[] = [
  /\b(?:un|una) activista\b/i,
  /\bciertas autoridades\b/i,
  /\blas empresas mencionadas\b/i,
  /\blos actores se[ñn]alados\b/i,
];

export const contarPalabras = (t: string): number =>
  t.trim() === '' ? 0 : t.trim().split(/\s+/).length;

const normalizar = (t: string): string =>
  t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

export function extraerCitas(texto: string): string[] {
  const re = /«([^»]+)»|“([^”]+)”|"([^"]+)"/g;
  const salida: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) salida.push((m[1] ?? m[2] ?? m[3] ?? '').trim());
  return salida;
}

export function extraerNumeros(texto: string): string[] {
  const sinUrls = texto.replace(/https?:\/\/\S+/g, ' ');
  return (sinUrls.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, ''));
}

export function extraerApertura(primerParrafo: string): string {
  return normalizar((primerParrafo ?? '').split(/\s+/).slice(0, 12).join(' '));
}

export interface Resultado {
  ok: boolean;
  errores: string[];
  advertencias: string[];
  metricas: { totalPalabras: number; palabrasPorParrafo: number[] };
}

export function validarBorrador(
  b: Borrador,
  notas: NotasParaValidar,
  aperturasPrevias: string[] = [], // primeras palabras de informes ya publicados
): Resultado {
  const reglas = REGLAS[b.formato];
  const errores: string[] = [];
  const advertencias: string[] = [];

  if (b.parrafos.length !== reglas.bloques.length) {
    errores.push(`Se esperaban ${reglas.bloques.length} párrafos y hay ${b.parrafos.length}.`);
  }

  const porParrafo = b.parrafos.map(contarPalabras);
  const total = porParrafo.reduce((a, n) => a + n, 0);

  porParrafo.forEach((n, i) => {
    const r = reglas.porParrafo[i];
    if (r && (n < r.min || n > r.max)) {
      errores.push(`Párrafo ${i + 1} (${reglas.bloques[i]}): ${n} palabras; debe tener entre ${r.min} y ${r.max}.`);
    }
  });
  if (total < reglas.total.min || total > reglas.total.max) {
    errores.push(`Total ${total} palabras; debe estar entre ${reglas.total.min} y ${reglas.total.max}.`);
  }

  if (b.titulo.length === 0 || b.titulo.length > 90) errores.push('El título debe tener entre 1 y 90 caracteres.');
  if (contarPalabras(b.bajada) > 35) errores.push('La bajada supera las 35 palabras.');

  const tablaTexto = Array.isArray(b.tabla_contraste)
    ? b.tabla_contraste.map((f) => `${f.dimension} ${f.lo_que_dice_el_medio ?? f.medio ?? ''} ${f.evidencia}`).join('\n')
    : '';
  const todo = [b.titulo, b.bajada, ...b.parrafos, tablaTexto].filter(Boolean).join('\n');

  const mediosNorm = (notas.mediosAnalizados ?? []).map(normalizar).filter(Boolean);
  for (const fila of b.tabla_contraste ?? []) {
    const diceText = (fila.lo_que_dice_el_medio ?? fila.medio ?? '').trim();
    const diceNorm = normalizar(diceText);
    if (!diceNorm || (mediosNorm.length > 0 && mediosNorm.includes(diceNorm)) || contarPalabras(diceText) < 3) {
      errores.push(
        `En tabla_contraste ("${fila.dimension}"), "lo_que_dice_el_medio" no puede limitarse al nombre del medio; sintetizá qué afirma o enfoca la pieza.`,
      );
      break;
    }
  }

  for (const re of FRASES_PROHIBIDAS) if (re.test(todo)) errores.push(`Frase prohibida: ${re}`);
  for (const re of ATRIBUCION_DE_INTENCION) if (re.test(todo)) errores.push(`Atribución de intención o acusación sin base: ${re}`);
  if (b.parrafos[0] && APERTURAS_PROHIBIDAS.some((re) => re.test(b.parrafos[0]!))) {
    errores.push('Apertura prohibida (fórmula repetida).');
  }

  // Reglas específicas por género cuando está clasificado.
  const generoActivo = b.genero ?? notas.genero;
  if (generoActivo === 'entrevista') {
    for (const re of CRITICAS_PROHIBIDAS_ENTREVISTA) {
      if (re.test(todo)) {
        errores.push('Inconsistencia de género (entrevista): no critiques falta de otra voz o contracara dentro de una entrevista; auditá repregunta, encuadre y datos sin respaldo.');
        break;
      }
    }
  } else if (generoActivo === 'opinion') {
    for (const re of CRITICAS_PROHIBIDAS_OPINION) {
      if (re.test(todo)) {
        errores.push('Inconsistencia de género (opinión): no exijas neutralidad ni balance de voces a una columna de opinión; auditá datos base y consistencia lógica.');
        break;
      }
    }
  } else if (generoActivo === 'noticia_dura') {
    for (const re of CRITICAS_PROHIBIDAS_NOTICIA_DURA) {
      if (re.test(todo)) {
        errores.push('Inconsistencia de género (noticia dura): no exijas análisis histórico extenso ni investigación de largo aliento a una cobertura de coyuntura.');
        break;
      }
    }
  } else if (generoActivo === 'gacetilla') {
    for (const re of CRITICAS_PROHIBIDAS_GACETILLA) {
      if (re.test(todo)) {
        errores.push('Inconsistencia de género (gacetilla): auditá transparencia comercial/editorial y afirmaciones promocionales sin chequeo, no estándares de investigación.');
        break;
      }
    }
  }

  if (generoActivo || (notas.actoresClave && notas.actoresClave.length > 0)) {
    for (const re of FRASES_VAGAS_ACTORES) {
      if (re.test(todo)) {
        errores.push('Redacción vaga: nombrá explícitamente a las personas, empresas u organismos en lugar de fórmulas anónimas genéricas.');
        break;
      }
    }
  }

  // Citas: máximo 15 palabras y deben existir en las notas del editor.
  const citasPermitidas = notas.citas.map((c) => normalizar(c.texto));
  for (const c of extraerCitas(todo)) {
    if (contarPalabras(c) > 15) errores.push(`Cita de ${contarPalabras(c)} palabras (máximo 15): «${c.slice(0, 40)}…»`);
    if (!citasPermitidas.some((p) => normalizar(c) === p)) errores.push(`Cita no cargada por el editor: «${c.slice(0, 40)}»`);
  }

  // Cifras: toda cifra del texto y de la tabla de contraste debe figurar en las notas.
  const corpusNotas = normalizar(notas.textoNotas);
  for (const n of new Set(extraerNumeros(todo))) {
    if (!corpusNotas.includes(normalizar(n))) errores.push(`Cifra no respaldada por las notas: ${n}`);
  }

  // Plantilla repetida: primeras 12 palabras iguales a las de un informe previo.
  const apertura = extraerApertura(b.parrafos[0] ?? '');
  if (apertura && aperturasPrevias.some((a) => normalizar(a) === apertura)) {
    errores.push('La apertura repite la de un informe anterior.');
  }

  if (!notas.citas.length) advertencias.push('El editor no cargó citas; el análisis no tendrá citas textuales.');

  return { ok: errores.length === 0, errores, advertencias, metricas: { totalPalabras: total, palabrasPorParrafo: porParrafo } };
}
