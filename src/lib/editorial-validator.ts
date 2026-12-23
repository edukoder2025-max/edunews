// editorial-validator.ts — sin dependencias. Valida un borrador contra las reglas editoriales.

export type Formato = 'informe' | 'nota_breve';

export interface Borrador {
  formato: Formato;
  titulo: string;
  bajada: string;
  parrafos: string[]; // en el orden de los bloques definidos en REGLAS
}

export interface NotasParaValidar {
  citas: { texto: string; url: string }[]; // citas cargadas por el editor (<= 15 palabras)
  textoNotas: string; // observaciones + cifras + "qué falta" + fechas de fuentes, todo en un solo texto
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
  documentos: 'Qué dicen los documentos',
  encuadre: 'Cómo lo encuadra la cobertura',
  omisiones: 'Qué queda afuera',
  falta: 'Qué falta',
  hechos_vs_inferencias: 'Hechos e inferencias',
  limites: 'Preguntas abiertas y límites',
  cierre: 'Cierre editorial',
};

export const CHECKLIST_EDITOR: readonly string[] = [
  '¿Abrí y leí el documento primario, no solo la cobertura?',
  '¿Cada cifra del texto está en mis notas con unidad y período?',
  '¿Cada cita tiene hasta 15 palabras y enlace?',
  '¿Separé hechos de inferencias sin atribuir intenciones?',
  '¿El texto aporta algo que no está en la fuente (contraste, omisión, contexto)?',
  '¿El cierre está firmado y es mío?',
  '¿Contacté al medio si señalo un error concreto?',
  '¿La ficha de fuentes está completa con fechas de revisión?',
  '¿Pasó el validador sin errores?',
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
];

export const APERTURAS_PROHIBIDAS: RegExp[] = [/^\s*el presente an[aá]lisis/i];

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

  const todo = [b.titulo, b.bajada, ...b.parrafos].join('\n');

  for (const re of FRASES_PROHIBIDAS) if (re.test(todo)) errores.push(`Frase prohibida: ${re}`);
  for (const re of ATRIBUCION_DE_INTENCION) if (re.test(todo)) errores.push(`Atribución de intención o acusación sin base: ${re}`);
  if (b.parrafos[0] && APERTURAS_PROHIBIDAS.some((re) => re.test(b.parrafos[0]!))) {
    errores.push('Apertura prohibida (fórmula repetida).');
  }

  // Citas: máximo 15 palabras y deben existir en las notas del editor.
  const citasPermitidas = notas.citas.map((c) => normalizar(c.texto));
  for (const c of extraerCitas(todo)) {
    if (contarPalabras(c) > 15) errores.push(`Cita de ${contarPalabras(c)} palabras (máximo 15): «${c.slice(0, 40)}…»`);
    if (!citasPermitidas.some((p) => normalizar(c) === p)) errores.push(`Cita no cargada por el editor: «${c.slice(0, 40)}»`);
  }

  // Cifras: toda cifra del texto debe figurar en las notas.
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
