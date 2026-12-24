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
  meta_descripcion?: string;
  parrafos: string[]; // en el orden de los bloques definidos en REGLAS
  tabla_contraste?: FilaContrasteValidar[];
}

export interface PersonaVerificadaInput {
  nombre: string;
  rol: string;
  fuente: string;
  es_figura_publica_central?: boolean;
}

export interface NotasParaValidar {
  genero?: Genero;
  actoresClave?: string[];
  mediosAnalizados?: string[];
  evidenciasRespaldadas?: string[];
  personasVerificadas?: PersonaVerificadaInput[];
  citas: { texto: string; url: string }[]; // citas cargadas por el editor (<= 15 palabras)
  textoNotas: string; // observaciones + criticas + cifras + "qué falta" + fechas de fuentes + actores, todo en un solo texto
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
  'Paso 1: ¿Clasifiqué genero y genero_pieza (entretenimiento_celebridades exige error factual verificable)?',
  'Regla 3a/3f: ¿Hay al menos una fuente primaria externa revisada con nombre humano real ("Redacción El Irónico" no cuenta)?',
  'Regla 3b: ¿Registré al menos una crítica con qué afirma la nota (cita <=15 pal. + URL), dato correcto y fuente?',
  'Regla 3d/3e: ¿Evité relleno evaluativo sin evidencia y verifiqué rol y fuente de cada persona no central nombrada?',
  '¿Cada cifra del texto y de la tabla de contraste está respaldada en mis notas?',
  '¿Cada cita tiene hasta 15 palabras, sin modificar y con enlace?',
  '¿Separé hechos de inferencias sin atribuir intenciones?',
  '¿Pasó el validador sin errores y el cierre lleva mi nombre y apellido humano?',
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

// Regla 3d: texto evaluativo de relleno prohibido si no tiene evidencia asociada en la oración/fila.
export const FRASES_RELLENO_EVALUATIVO: readonly string[] = [
  'con precision',
  'rigor informativo adecuado',
  'tono respetuoso y ordenado',
  'tono respetuoso',
  'analisis riguroso',
  'cumple correctamente',
];

// Regla 4.11 (Instrucciones Maestras): críticas de bajo valor que no justifican un informe ni reemplazan evidencia.
export const CRITICAS_BAJO_VALOR_PATTERNS: readonly RegExp[] = [
  /\bno\s+enlaza(?:n)?\s+(?:la|el|a\s+la|al|su)?\s*(?:fuente|norma|resoluci[oó]n|decreto|ley|informe|texto|documento|link|enlace)\b/i,
  /\bomite(?:n)?\s+enlazar\b/i,
  /\bfalta\s+(?:el\s+)?enlace\s+(?:a\s+la|al)\b/i,
  /\bno\s+incluye(?:n)?\s+(?:el|los)\s+anexos?\b/i,
  /\bsin\s+incluir\s+(?:el|los)\s+anexos?\b/i,
];

const META_AUTOELOGIO_RE =
  /\b(an[aá]lisis riguroso|rigurosa auditor[ií]a|auditor[ií]a rigurosa|m[aá]xima precisi[oó]n|investigaci[oó]n exhaustiva|an[aá]lisis exhaustivo|imparcialidad absoluta)\b/i;

export function isLowValueCritiqueText(text: string): boolean {
  return CRITICAS_BAJO_VALOR_PATTERNS.some((re) => re.test(text));
}

export function validarMetaDescripcionCompleta(desc: string): { ok: boolean; error?: string } {
  const clean = desc.trim().replace(/\s+/g, ' ');
  if (!clean) return { ok: false, error: 'La meta descripción está vacía.' };
  if (clean.length > 155) {
    return { ok: false, error: `Meta descripción de ${clean.length} caracteres (máximo 155).` };
  }
  if (/(\.\.\.|…)$/u.test(clean) || !/[.!?]$/u.test(clean)) {
    return { ok: false, error: 'La meta descripción debe cerrar como oración completa sin cortarse.' };
  }
  if (META_AUTOELOGIO_RE.test(clean)) {
    return { ok: false, error: 'La meta descripción no debe incluir autoelogios ("análisis riguroso", etc.).' };
  }
  return { ok: true };
}

const NO_ES_PERSONA_INICIO = new Set([
  'informe', 'nota', 'auditoria', 'boletin', 'ministerio', 'secretaria', 'direccion', 'subsecretaria',
  'instituto', 'fundacion', 'universidad', 'tribunal', 'corte', 'juzgado', 'fiscalia', 'comision',
  'congreso', 'senado', 'camara', 'gobierno', 'estado', 'municipio', 'municipalidad', 'provincia',
  'ciudad', 'banco', 'diario', 'revista', 'canal', 'radio', 'agencia', 'redaccion', 'proyecto',
  'programa', 'plan', 'ley', 'decreto', 'resolucion', 'acuerdo', 'convenio', 'fallo', 'sentencia',
  'premios', 'premio', 'globo', 'oscar', 'oscars', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'su', 'sus', 'buenos', 'estados',
  'reino', 'america', 'nueva', 'santa', 'mar', 'puerto', 'villa', 'san', 'gdelt', 'indec', 'noaa',
  'clarin', 'perfil', 'nacion', 'pagina', 'ciper', 'ambito', 'infobae', 'cronista', 'pais',
  'cuadro', 'ficha', 'contexto', 'hechos', 'preguntas', 'cierre', 'foco', 'encuadre', 'titulo',
  'titular', 'dato', 'datos', 'cifra', 'cifras', 'pieza', 'medio', 'medios', 'fuente', 'fuentes',
  'tabla', 'afirma', 'afirmaciones', 'senala', 'indica', 'muestra', 'expone', 'omite', 'presenta',
  'sostiene', 'describe', 'agrega', 'cita', 'incluye', 'excluye', 'cuestiona', 'exige', 'falta',
  'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo', 'enero', 'febrero',
  'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'setiembre', 'octubre',
  'noviembre', 'diciembre', 'sin', 'sobre', 'durante', 'entre', 'desde', 'hacia', 'segun', 'contra',
  'para', 'aunque', 'mientras', 'cuando', 'porque', 'como', 'pero', 'ademas', 'tambien', 'luego',
  'antes', 'despues', 'no', 'si', 'hay', 'hubo', 'solo', 'casi', 'cobertura', 'editorial', 'legacy',
]);

const ROLE_PERSONA_PREFIJOS =
  /\b(?:sr\.?|sra\.?|dr\.?|dra\.?|lic\.?|ing\.?|prof\.?|testigo|vecin[oa]|abogad[oa]|m[eé]dic[oa]|juez(?:a)?|fiscal|vocer[oa]|madre|padre|hij[oa]|herman[oa]|espos[oa]|novi[oa]|excompa[ñn]er[oa]|asistente|representante)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}(?:\s+(?:de|del|la|y)\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}|\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20})+)/g;

const CONECTORES_NOMBRE = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'do']);

function extraerNombresPersonasCandidatas(fragmentos: readonly string[]): string[] {
  const encontrados = new Set<string>();
  const nombreRe = /([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}(?:\s+(?:de|del|la|y)\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}|\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{1,20}){1,3})/g;

  for (const rawFrag of fragmentos) {
    const sinUrls = rawFrag.replace(/https?:\/\/\S+/g, ' ');
    let roleMatch: RegExpExecArray | null;
    ROLE_PERSONA_PREFIJOS.lastIndex = 0;
    while ((roleMatch = ROLE_PERSONA_PREFIJOS.exec(sinUrls)) !== null) {
      const candidate = roleMatch[1]?.trim();
      if (candidate) encontrados.add(candidate);
    }

    for (const rawSentence of sinUrls.split(/[.!?;:\n]+/)) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;
      nombreRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = nombreRe.exec(sentence)) !== null) {
        const candidate = m[1]!.trim();
        const tokens = candidate.split(/\s+/);
        const nonConnectors = tokens.filter((t) => !CONECTORES_NOMBRE.has(normalizar(t)));
        if (nonConnectors.length < 2) continue;
        if (nonConnectors.some((t) => NO_ES_PERSONA_INICIO.has(normalizar(t)))) continue;
        encontrados.add(candidate);
      }
    }
  }
  return [...encontrados];
}

function tieneEvidenciaEnOracion(
  oracion: string,
  citasPermitidasNorm: string[],
  corpusNotas: string,
  evidenciasNorm: string[],
): boolean {
  const citasEnOracion = extraerCitas(oracion);
  if (citasEnOracion.some((c) => citasPermitidasNorm.includes(normalizar(c)))) return true;

  const numerosEnOracion = extraerNumeros(oracion);
  if (numerosEnOracion.some((n) => corpusNotas.includes(normalizar(n)))) return true;

  const normOracion = normalizar(oracion);
  if (evidenciasNorm.some((ev) => ev.length >= 4 && normOracion.includes(ev))) return true;

  return false;
}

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
  if (typeof b.meta_descripcion === 'string' && b.meta_descripcion.trim().length > 0) {
    const metaCheck = validarMetaDescripcionCompleta(b.meta_descripcion);
    if (!metaCheck.ok && metaCheck.error) {
      errores.push(metaCheck.error);
    }
  }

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
  for (const re of CRITICAS_BAJO_VALOR_PATTERNS) {
    if (re.test(todo)) {
      errores.push(`Crítica de bajo valor no permitida (Regla 4.11): evitá señalar que la nota "no enlaza" o "no incluye el anexo" sin contradicción material.`);
      break;
    }
  }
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

  // Regla 3d: bloquear frases de relleno evaluativo cuando no tengan evidencia asociada en esa oración o fila.
  const evidenciasNorm = (notas.evidenciasRespaldadas ?? []).map(normalizar).filter((s) => s.length >= 4);
  const unidadesTexto = [b.titulo, b.bajada, ...b.parrafos, ...(b.tabla_contraste ?? []).map((f) => `${f.lo_que_dice_el_medio ?? f.medio ?? ''} ${f.evidencia}`)];
  for (const unidad of unidadesTexto) {
    for (const oracion of unidad.split(/[.!?;]+|\n+/)) {
      const oracionNorm = normalizar(oracion);
      if (!oracionNorm) continue;
      for (const frase of FRASES_RELLENO_EVALUATIVO) {
        if (oracionNorm.includes(frase) && !tieneEvidenciaEnOracion(oracion, citasPermitidas, corpusNotas, evidenciasNorm)) {
          errores.push(`Texto de relleno evaluativo sin evidencia asociada: "${frase}".`);
          break;
        }
      }
    }
  }

  // Regla 3e: toda persona no central nombrada en el informe debe figurar en personas_verificadas con rol y fuente.
  const personasRegistradas = new Set<string>();
  const personasIncompletas: string[] = [];
  for (const p of notas.personasVerificadas ?? []) {
    const key = normalizar(p.nombre);
    if (!key) continue;
    if (!p.es_figura_publica_central && (!p.rol?.trim() || !p.fuente?.trim())) {
      personasIncompletas.push(p.nombre);
      continue;
    }
    personasRegistradas.add(key);
  }
  if (personasIncompletas.length > 0) {
    errores.push(`Personas verificadas sin rol o fuente completos: ${personasIncompletas.join(', ')}.`);
  }
  const conocidosNoPersona = new Set([
    ...mediosNorm,
    ...evidenciasNorm,
  ]);
  const fragmentosPersona = [
    b.titulo,
    b.bajada,
    ...b.parrafos,
    ...(b.tabla_contraste ?? []).flatMap((f) => [f.dimension, f.lo_que_dice_el_medio ?? f.medio ?? '', f.evidencia]),
  ].filter(Boolean);
  for (const candidato of extraerNombresPersonasCandidatas(fragmentosPersona)) {
    const normCand = normalizar(candidato);
    if (conocidosNoPersona.has(normCand)) continue;
    if ([...conocidosNoPersona].some((k) => k.length >= 4 && (k === normCand || k.includes(normCand)))) continue;
    if (![...personasRegistradas].some((reg) => reg === normCand || reg.includes(normCand) || normCand.includes(reg))) {
      errores.push(`Persona nombrada sin verificación en notas del editor (personas_verificadas con rol y fuente): ${candidato}.`);
    }
  }

  // Plantilla repetida: primeras 12 palabras iguales a las de un informe previo.
  const apertura = extraerApertura(b.parrafos[0] ?? '');
  if (apertura && aperturasPrevias.some((a) => normalizar(a) === apertura)) {
    errores.push('La apertura repite la de un informe anterior.');
  }

  if (!notas.citas.length) advertencias.push('El editor no cargó citas; el análisis no tendrá citas textuales.');

  return { ok: errores.length === 0, errores, advertencias, metricas: { totalPalabras: total, palabrasPorParrafo: porParrafo } };
}
