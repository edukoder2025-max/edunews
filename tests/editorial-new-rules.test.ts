import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePublicationCadence } from '../src/lib/editorial-cadence';
import { evaluateInformeForPublication } from '../src/lib/editorial-publish-guard';
import { CriticaInformeSchema } from '../src/lib/editorial-schemas';
import { REGLAS, validarBorrador } from '../src/lib/editorial-validator';
import { ejecutarControlesPostVerificacion } from '../src/lib/pipeline/controles';
import { approveExecutionAndPublish, type PipelineRepository } from '../src/lib/pipeline/orchestrator';
import { hasAccessibleKeyDocuments, hasVerifiedPrimarySources, parsePublishedInforme } from '../src/lib/public-reports';

const words = ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete'];
const makeWords = (n: number) => Array.from({ length: n }, (_, i) => words[i % 7]).join(' ');
const validNotaParrafos = REGLAS.nota_breve.porParrafo.map((r) => makeWords(Math.round((r.min + r.max) / 2)));

test('Regla 1: acusación de error exige cita textual exacta de la pieza (<=15 palabras)', async () => {
  // Esquema rechaza etiqueta genérica o más de 15 palabras
  assert.equal(
    CriticaInformeSchema.safeParse({
      que_afirma_nota: 'Confunde pesos con dólares en el plan obligatorio.',
      cita_texto: 'Cita registrada en evidencia primaria',
      cita_url: 'https://www.perfil.com/nota-aysa',
      dato_correcto: 'El comunicado oficial indica $2,89 billones en pesos argentinos.',
      fuente_donde_se_comprueba: 'https://www.argentina.gob.ar/noticias/aysa',
      es_error_factual_verificable: true,
    }).success,
    false,
  );

  // controles.ts invalida error_factual sin cita_pieza
  const primaryUrl = 'https://www.argentina.gob.ar/noticias/aysa';
  const fetcher: typeof fetch = async () =>
    new Response('<html><body>Plan de Accion obligatorio de $2,89 billones en pesos</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });

  const noQuote = await ejecutarControlesPostVerificacion(
    {
      fuentes: [{ url: primaryUrl, clase: 'fuente_primaria', organismo: 'Ministerio de Economía', fecha_documento: '2026-12-22' }],
      libro: [
        {
          afirmacion_id: 'A1',
          evidencia: { fuente_url: primaryUrl, ubicacion: 'Comunicado', cita_corta: null, dato: 'Plan en $2,89 billones.' },
          estado: 'contradice',
          nota: '',
        },
      ],
      cifras: [],
      hallazgos: [
        {
          tipo: 'error_factual',
          afirmacion_id: 'A1',
          dato_correcto: 'Confunde moneda.',
          fuente_url: primaryUrl,
          gravedad: 'alta',
        },
      ],
      veredicto: 'con_hallazgos',
    },
    { publicadoSegunMedio: '2026-12-23', fetcher, skipDnsLookup: true },
  );
  assert.equal(noQuote.hallazgos[0]?.validado_en_codigo, false);
  assert.match(noQuote.hallazgos[0]?.motivo_invalidacion ?? '', /frase exacta de la pieza/i);

  // validarBorrador exige transcribir la cita literal de la pieza cuando acusa error
  const failDraft = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Confusión monetaria en la cobertura oficial sobre AySA',
      bajada: 'El diario escribió dólares donde el documento dice pesos.',
      parrafos: validNotaParrafos,
    },
    {
      citas: [],
      citasPieza: [{ texto: 'plan de acción obligatorio por USD 2,89 billones', url: 'https://www.perfil.com/aysa' }],
      exigeCitaPiezaPorAcusacion: true,
      hallazgoErrorComprobado: true,
      textoNotas: 'AySA 2,89 pesos dolares USD',
    },
  );
  assert.equal(failDraft.ok, false);
  assert.ok(failDraft.errores.some((e) => /Sin cita textual exacta de la pieza/i.test(e)));

  const okDraft = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Error monetario en el plan obligatorio de AySA',
      bajada: 'El diario escribió dólares donde la norma oficial fija pesos.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} La nota escribió «plan de acción obligatorio por USD 2,89 billones».`,
        validNotaParrafos[2]!,
        validNotaParrafos[3]!,
      ],
    },
    {
      citas: [],
      citasPieza: [{ texto: 'plan de acción obligatorio por USD 2,89 billones', url: 'https://www.perfil.com/aysa' }],
      exigeCitaPiezaPorAcusacion: true,
      hallazgoErrorComprobado: true,
      textoNotas: 'AySA 2,89 pesos dolares USD',
    },
  );
  assert.equal(okDraft.errores.some((e) => /Sin cita textual/i.test(e)), false);
});

test('Regla 2: no se imputa al medio un error de una cita de un tercero salvo que la haga suya', async () => {
  assert.equal(
    CriticaInformeSchema.safeParse({
      que_afirma_nota: 'Reproduce cita de una economista privada que invierte los grupos.',
      cita_texto: 'Los ingresos informales más que duplican los de los segundos',
      cita_url: 'https://www.lanacion.com.ar/indec',
      dato_correcto: 'El Cuadro 2.3 del INDEC indica que el formal duplica al informal.',
      fuente_donde_se_comprueba: 'https://www.indec.gob.ar/cuadro.pdf',
      es_error_factual_verificable: true,
      es_cita_de_tercero: true,
      medio_la_hace_suya: false,
    }).success,
    false,
  );

  const blameBlocked = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Error del diario al invertir datos laborales del INDEC',
      bajada: 'LA NACION invierte los promedios laborales en su nota.',
      parrafos: validNotaParrafos,
    },
    {
      citas: [],
      soloCitasTercerosNoAsumidas: true,
      hallazgoErrorComprobado: true,
      textoNotas: 'INDEC formal informal',
    },
  );
  assert.equal(blameBlocked.ok, false);
  assert.ok(blameBlocked.errores.some((e) => /cita de tercero/i.test(e)));
});

test('Regla 3: reparo de forma o nomenclatura exige comprobar taxonomía oficial del emisor (BCRA serie P)', async () => {
  assert.equal(
    CriticaInformeSchema.safeParse({
      que_afirma_nota: 'Llama Comunicación P al Comunicado 51247 del BCRA.',
      cita_texto: 'mediante la Comunicación «P» 51247',
      cita_url: 'https://www.lanacion.com.ar/bancos',
      dato_correcto: 'En realidad Comunicación P corresponde a comunicados de prensa del BCRA.',
      fuente_donde_se_comprueba: 'https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Buscador_de_comunicaciones.asp',
      es_reparo_nomenclatura: true,
      taxonomia_emisor_verificada: false,
    }).success,
    false,
  );

  const bcraTaxUrl = 'https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Buscador_de_comunicaciones.asp';
  const docUrl = 'https://www.boletinoficial.gob.ar/detalleAviso/primera/352083/20261221';
  const fetcher: typeof fetch = async () =>
    new Response('<html><body>Tipos de comunicaciones P Corresponden a comunicados de prensa Aclárase</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });

  const withoutTax = await ejecutarControlesPostVerificacion(
    {
      fuentes: [{ url: docUrl, clase: 'fuente_primaria', organismo: 'Poder Ejecutivo Nacional', fecha_documento: '2026-12-21' }],
      libro: [
        {
          afirmacion_id: 'A1',
          evidencia: { fuente_url: docUrl, ubicacion: 'Art. 3', cita_corta: null, dato: 'Asueto APN.' },
          estado: 'documentado',
          nota: '',
        },
      ],
      cifras: [],
      hallazgos: [
        {
          tipo: 'encuadre_discutible',
          afirmacion_id: 'A1',
          dato_correcto: 'La nota llama Comunicación P en lugar de Comunicado 51247.',
          fuente_url: docUrl,
          gravedad: 'baja',
          es_reparo_nomenclatura: true,
          taxonomia_emisor_verificada: null,
        },
      ],
      veredicto: 'con_hallazgos',
    },
    { publicadoSegunMedio: '2026-12-24', fetcher, skipDnsLookup: true },
  );
  assert.equal(withoutTax.hallazgos[0]?.validado_en_codigo, false);
  assert.match(withoutTax.hallazgos[0]?.motivo_invalidacion ?? '', /taxonomía oficial del emisor/i);

  const withTax = await ejecutarControlesPostVerificacion(
    {
      fuentes: [{ url: docUrl, clase: 'fuente_primaria', organismo: 'Poder Ejecutivo Nacional', fecha_documento: '2026-12-21' }],
      libro: [
        {
          afirmacion_id: 'A1',
          evidencia: { fuente_url: docUrl, ubicacion: 'Art. 3', cita_corta: null, dato: 'Asueto APN.' },
          estado: 'documentado',
          nota: '',
        },
      ],
      cifras: [],
      hallazgos: [
        {
          tipo: 'consistente',
          afirmacion_id: 'A1',
          dato_correcto: 'Nomenclatura oficial verificada en serie P.',
          fuente_url: docUrl,
          gravedad: 'media',
          es_reparo_nomenclatura: true,
          taxonomia_emisor_verificada: {
            emisor: 'BCRA',
            fuente_url: bcraTaxUrl,
            criterio: 'Serie P corresponde a comunicados de prensa oficiales.',
          },
        },
      ],
      veredicto: 'con_hallazgos',
    },
    { publicadoSegunMedio: '2026-12-24', fetcher, skipDnsLookup: true },
  );
  assert.equal(withTax.hallazgos[0]?.validado_en_codigo, true);
});

test('Regla 4: si un documento clave no pudo abrirse la insignia de contraste permanece desactivada', async () => {
  const reportInacc = parsePublishedInforme({
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'subsidios-sin-anexo',
    titulo: 'Subsidios al transporte',
    formato: 'informe',
    analisis: JSON.stringify({
      formato: 'informe',
      etiqueta_editorial: 'Informe',
      documento_clave_inaccesible: true,
      documentos_inaccesibles: ['Anexo II Res. 94/2026 (HTTP 500)'],
      parrafos: ['Texto breve.'],
      fuentes: [
        {
          url: 'https://www.boletinoficial.gob.ar/detalleAviso/primera/352270/20261223',
          clase: 'fuente_primaria',
          organismo_o_medio: 'Secretaría de Transporte',
          fecha_documento: '2026-12-23',
          revisada_por: 'Israel Sarmiento',
          revisada_en: '2026-12-24T12:00:00Z',
        },
      ],
    }),
    publicado_en: '2026-12-24T12:00:00Z',
    creado_en: '2026-12-24T11:00:00Z',
  });
  assert.equal(hasAccessibleKeyDocuments(reportInacc), false);
  assert.equal(hasVerifiedPrimarySources(reportInacc), false);

  const primaryOk = 'https://www.boletinoficial.gob.ar/detalleAviso/primera/352270/20261223';
  const fetcher: typeof fetch = async () =>
    new Response('<html><body>Texto principal de Resolucion 94</body></html>', { status: 200 });
  const res = await ejecutarControlesPostVerificacion(
    {
      fuentes: [{ url: primaryOk, clase: 'fuente_primaria', organismo: 'Secretaría de Transporte', fecha_documento: '2026-12-23' }],
      libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: primaryOk, ubicacion: 'Art. 2', cita_corta: null, dato: '13 empresas.' }, estado: 'documentado', nota: '' }],
      cifras: [],
      hallazgos: [{ tipo: 'consistente', afirmacion_id: 'A1', dato_correcto: 'Conteo coincidente.', fuente_url: primaryOk, gravedad: 'media' }],
      documento_clave_inaccesible: true,
      documentos_inaccesibles: ['Anexo II Res. 94/2026'],
      veredicto: 'con_hallazgos',
    },
    { publicadoSegunMedio: '2026-12-24', fetcher, skipDnsLookup: true },
  );
  assert.equal(res.documentoClaveInaccesible, true);
  assert.equal(res.etiquetaRecomendada, 'Informe');
});

test('Reglas 5 y 6: resumen/titular/bajada/cuerpo no pueden contradecirse ni titular "descuido/error" como probable', () => {
  const polarityClash = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Cobertura consistente de LA NACION con un descuido en cifras',
      bajada: 'LA NACION reproduce con exactitud las cifras oficiales sin desvíos relevantes.',
      resumen: 'Cobertura consistente sin errores del medio.',
      parrafos: validNotaParrafos,
    },
    { citas: [], textoNotas: 'cifras oficiales' },
  );
  assert.equal(polarityClash.ok, false);
  assert.ok(polarityClash.errores.some((e) => /Contradicción/i.test(e)));

  const bodyVsBajadaClash = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Resoluciones de transporte en la nota de Infobae',
      bajada: 'La cobertura no distingue su vía de recupero ante las empresas.',
      parrafos: [
        validNotaParrafos[0]!,
        validNotaParrafos[1]!,
        `${validNotaParrafos[2]} Aunque el cuerpo menciona la vía de recupero del artículo noveno, falta destacar el procedimiento.`,
        validNotaParrafos[3]!,
      ],
    },
    { citas: [], textoNotas: 'transporte recupero articulo noveno' },
  );
  assert.equal(bodyVsBajadaClash.ok, false);
  assert.ok(bodyVsBajadaClash.errores.some((e) => /Contradicción entre resumen\/bajada y cuerpo/i.test(e)));

  const decreeVsResClash = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Resolución oficial sobre subsidios al transporte',
      bajada: 'Cotejo frente a las Resoluciones 94/2026 y 95/2026 oficiales.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} La Resolución 94/2026 fija el alcance administrativo.`,
        validNotaParrafos[2]!,
        `${validNotaParrafos[3]} Al final basta mirar la letra del decreto para entender la medida.`,
      ],
    },
    { citas: [], textoNotas: 'Resolución 94/2026 95/2026' },
  );
  assert.equal(decreeVsResClash.ok, false);
  assert.ok(decreeVsResClash.errores.some((e) => /nomenclatura normativa/i.test(e)));

  const probableHeadline = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Cifras del INDEC y un descuido en una cita final',
      bajada: 'Una cita privada presenta los términos invertidos al cierre.',
      parrafos: [
        validNotaParrafos[0]!,
        validNotaParrafos[1]!,
        `${validNotaParrafos[2]} Se observa una probable inversión del sujeto en la cita.`,
        validNotaParrafos[3]!,
      ],
    },
    { citas: [], hallazgoErrorComprobado: true, textoNotas: 'INDEC' },
  );
  assert.equal(probableHeadline.ok, false);
  assert.ok(probableHeadline.errores.some((e) => /probable/i.test(e)));
});

test('Regla 7 / Protocolo: ritmo inicial 1/día, objetivo 2/día (>=4 h), cuarentena 3 h y bajada automática', async () => {
  const now = new Date('2026-12-25T21:00:00Z'); // 18:00 ART

  // Publicar minutos después de la anterior falla (< 4 h)
  const minutesAfter = evaluatePublicationCadence(['2026-12-25T20:55:00Z'], { now, phase: 'objetivo' });
  assert.equal(minutesAfter.allowed, false);
  assert.match(minutesAfter.blockedReasons[0] ?? '', /4 horas/);

  // Fase inicial (2 semanas): máximo 1 por día ART aunque hayan pasado >= 4 h
  const secondInInitial = evaluatePublicationCadence(['2026-12-25T15:00:00Z'], { now, phase: 'inicial' });
  assert.equal(secondInInitial.allowed, false);
  assert.equal(secondInInitial.effectiveMaxPerDay, 1);
  assert.match(secondInInitial.blockedReasons[0] ?? '', /fase inicial/i);

  // Fase objetivo: 2da publicación del día separada por 6 h (12:00 ART -> 18:00 ART) pasa
  const secondInTarget = evaluatePublicationCadence(['2026-12-25T15:00:00Z'], { now, phase: 'objetivo' });
  assert.equal(secondInTarget.allowed, true);
  assert.equal(secondInTarget.effectiveMaxPerDay, 2);
  assert.deepEqual(secondInTarget.recommendedSlotsArt, ['12:00', '18:00']);

  // 3ra publicación del mismo día ART en fase objetivo falla
  const thirdInTarget = evaluatePublicationCadence(
    ['2026-12-25T15:00:00Z', '2026-12-25T10:00:00Z'],
    { now, phase: 'objetivo' },
  );
  assert.equal(thirdInTarget.allowed, false);
  assert.match(thirdInTarget.blockedReasons.join(' '), /cupo diario/i);

  // Regla de bajada automática: >1 corrección en 7 días baja a 1/día incluso en fase objetivo
  const downgradedByCorrections = evaluatePublicationCadence(['2026-12-25T15:00:00Z'], {
    now,
    phase: 'objetivo',
    recentCorrections7d: 2,
  });
  assert.equal(downgradedByCorrections.allowed, false);
  assert.equal(downgradedByCorrections.downgradeActive, true);
  assert.equal(downgradedByCorrections.effectiveMaxPerDay, 1);

  // Regla de bajada automática: error gravedad alta en 7 días baja a 1/día
  const downgradedByHigh = evaluatePublicationCadence(['2026-12-25T15:00:00Z'], {
    now,
    phase: 'objetivo',
    hasHighSeverityPublishedError7d: true,
  });
  assert.equal(downgradedByHigh.allowed, false);
  assert.equal(downgradedByHigh.downgradeActive, true);
  assert.equal(downgradedByHigh.effectiveMaxPerDay, 1);

  // Bajada previa sin confirmación humana explícita sigue en 1/día
  const waitingConfirm = evaluatePublicationCadence(['2026-12-25T15:00:00Z'], {
    now,
    phase: 'objetivo',
    wasDowngraded: true,
    downgradeConfirmedCleared: false,
  });
  assert.equal(waitingConfirm.allowed, false);
  assert.equal(waitingConfirm.downgradeActive, true);

  // Cuarentena mínima de 3 horas entre borrador final y publicación
  const quarantineBlocked = evaluatePublicationCadence([], {
    now,
    draftReadyAt: '2026-12-25T19:00:00Z', // hace solo 2 horas
  });
  assert.equal(quarantineBlocked.allowed, false);
  assert.equal(quarantineBlocked.quarantinePassed, false);
  assert.match(quarantineBlocked.blockedReasons[0] ?? '', /cuarentena mínima/i);

  const quarantineOk = evaluatePublicationCadence([], {
    now,
    draftReadyAt: '2026-12-25T17:30:00Z', // hace 3.5 horas
  });
  assert.equal(quarantineOk.allowed, true);
  assert.equal(quarantineOk.quarantinePassed, true);

  // evaluateInformeForPublication bloquea si hay otra publicación hace 5 minutos
  const pubGuard = evaluateInformeForPublication({
    informe: { id: 'inf-new', titulo: 'T', formato: 'nota_breve', genero: 'noticia_dura', genero_pieza: 'noticia_dura', bajada: 'B', analisis: '{}' },
    notas: {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      genero_pieza: 'noticia_dura',
      observaciones: ['Obs 1 larga para cumplir 15 chars.', 'Obs 2 larga para cumplir 15 chars.', 'Obs 3 larga para cumplir 15 chars.'],
      que_falta: 'Descripción de al menos veinte caracteres sobre omisión.',
      editor: 'Israel Sarmiento',
    },
    fuentes: [
      {
        url: 'https://www.indec.gob.ar/doc',
        clase: 'fuente_primaria',
        titulo_corto: 'Informe INDEC',
        organismo_o_medio: 'INDEC',
        fecha_documento: '2026-12-24',
        revisada_por: 'Israel Sarmiento',
        revisada_en: '2026-12-24T10:00:00Z',
      },
      {
        url: 'https://www.clarin.com/nota',
        clase: 'cobertura_analizada',
        titulo_corto: 'Nota Clarín',
        organismo_o_medio: 'Clarín',
        fecha_documento: '2026-12-24',
        revisada_por: 'Israel Sarmiento',
        revisada_en: '2026-12-24T10:00:00Z',
      },
    ],
    citas: [],
    cifras: [],
    criticas: [
      {
        que_afirma_nota: 'Afirma dato en la pieza analizada.',
        cita_texto: 'cifra de ejemplo exacta',
        cita_url: 'https://www.clarin.com/nota',
        dato_correcto: 'Dato correcto verificado en documento primario.',
        fuente_donde_se_comprueba: 'https://www.indec.gob.ar/doc',
        es_error_factual_verificable: false,
      },
    ],
    recentOutlets: [
      { id: 'inf-prev-1', publishedAt: '2026-12-25T20:55:00Z', outlets: ['Perfil'] },
      { id: 'inf-prev-2', publishedAt: '2026-12-10T10:00:00Z', outlets: ['Infobae'] },
      { id: 'inf-prev-3', publishedAt: '2026-12-08T10:00:00Z', outlets: ['Ámbito'] },
    ],
    aperturasPrevias: [],
    now,
  });
  assert.equal(pubGuard.ok, false);
  if (!pubGuard.ok) {
    assert.ok(pubGuard.validationErrors.some((e) => /4 horas/i.test(e)));
  }

  // approveExecutionAndPublish bloquea sin ficha de 5 puntos y por cuarentena < 3 h
  const makeSnapshot = (encuadre: Record<string, unknown>) => ({
    execution: {
      id: 'ex-1',
      slug_informe: 'informe-test-cadence',
      estado: 'pendiente_humano' as const,
      etapa: 5,
      ciclos: 1,
      url_pieza: 'https://www.lanacion.com.ar/economia/nota/',
      url_canonica: 'https://www.lanacion.com.ar/economia/nota/',
      url_hash: 'h',
      medio: 'LA NACION',
      medio_slug: 'la-nacion',
      publicado_segun_medio: '2026-12-24',
      visto_por_sistema: '2026-12-24T12:00:00Z',
      observaciones_editor: ['Obs 1'],
      citas_editor: [],
      fuentes_editor: [],
      genero: 'noticia_dura' as const,
      titular_pieza: 'Titular',
      encuadre,
      lectura_automatica: false,
      robots_permitido: true,
      tokens_por_clave: {},
      errores: [],
      motivo_cierre: null,
      pausa_clave_rol: null,
      pausa_motivo: null,
      informe_id: null,
      aprobado_por: null,
      aprobado_en: null,
      creado_en: '2026-12-24T12:00:00Z',
      actualizado_en: '2026-12-24T12:00:00Z',
    },
    afirmaciones: [],
    controles: {
      libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: 'https://www.indec.gob.ar/doc', ubicacion: 'Cuadro 1', cita_corta: null, dato: 'Dato' }, estado: 'documentado' as const, nota: '', validado_en_codigo: true, motivo_invalidacion: null }],
      cifras: [],
      fuentes: [{ url: 'https://www.indec.gob.ar/doc', clase: 'fuente_primaria' as const, organismo: 'INDEC', fecha_documento: '2026-12-24', http_status: 200, dominio_plausible: true, visto_por_sistema: '2026-12-24T12:00:00Z', publicado_segun_medio: '2026-12-24', publicado_verificado: null }],
      hallazgos: [{ tipo: 'consistente' as const, afirmacion_id: 'A1', dato_correcto: 'Coincide', fuente_url: 'https://www.indec.gob.ar/doc', gravedad: 'media' as const, validado_en_codigo: true, motivo_invalidacion: null }],
      documentoClaveInaccesible: false,
      documentosInaccesibles: [],
      etiquetaRecomendada: 'Informe verificado' as const,
      sinHallazgos: false,
      motivoSinHallazgos: null,
      erroresControl: [],
    },
    borradores: [{ id: 'b1', version: 1, formato: 'nota_breve' as const, titulo: 'T', bajada: 'B', parrafos: validNotaParrafos, modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
    auditorias: [{ id: 'a1', borrador_id: 'b1', ciclo: 1, veredicto: 'aprobado' as const, puntajes: { fidelidad: 9, neutralidad: 9, cautela: 9, aporte: 9, fuentes: 9, claridad: 9 }, problemas: [], objeciones_fuertes: [], instrucciones_correccion: [], resumen_para_dueno: 'OK', modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
    notas_humanas: [],
  });

  // Sin ficha de aprobación bajo protocolo -> bloqueado
  const repoSinFicha: Partial<PipelineRepository> = {
    async listRecentPublishedOutlets() { return []; },
    async getExecutionFull() { return makeSnapshot({ protocolo_redaccion_profunda: true }); },
  };
  const blockedNoFicha = await approveExecutionAndPublish(
    { ejecucionId: 'ex-1', aprobadorNombre: 'Israel Sarmiento' },
    { repo: repoSinFicha as PipelineRepository, now: () => now },
  );
  assert.equal(blockedNoFicha.ok, false);
  assert.match(blockedNoFicha.error ?? '', /ficha de aprobación de 5 puntos/i);

  // Con borrador reciente (< 3 h cuarentena) -> bloqueado
  const repoCuarentena: Partial<PipelineRepository> = {
    async listRecentPublishedOutlets() { return []; },
    async getExecutionFull() {
      return makeSnapshot({
        borrador_finalizado_en: '2026-12-25T19:30:00Z',
      });
    },
  };
  const blockedQuarantine = await approveExecutionAndPublish(
    { ejecucionId: 'ex-1', aprobadorNombre: 'Israel Sarmiento' },
    { repo: repoCuarentena as PipelineRepository, now: () => now },
  );
  assert.equal(blockedQuarantine.ok, false);
  assert.match(blockedQuarantine.error ?? '', /cuarentena mínima/i);

  // Con otra publicación hace 5 minutos -> bloqueado por 4 horas
  const fakeRepo: Partial<PipelineRepository> = {
    async listRecentPublishedOutlets() {
      return [{ id: 'pub-1', publishedAt: '2026-12-25T20:55:00Z', outlets: ['Clarín'] }];
    },
    async getExecutionFull() { return makeSnapshot({}); },
  };
  const pubBlocked = await approveExecutionAndPublish(
    { ejecucionId: 'ex-1', aprobadorNombre: 'Israel Sarmiento' },
    { repo: fakeRepo as PipelineRepository, now: () => now },
  );
  assert.equal(pubBlocked.ok, false);
  assert.match(pubBlocked.error ?? '', /4 horas/);
});

test('Protocolo Fase 5 Capa 4: bloquea falla/yerra sin criterio explícito y patrón "X acierta, pero…" repetido', () => {
  // Longitud oficial del protocolo: informe 600-900, nota_breve 300-400
  assert.deepEqual(REGLAS.informe.total, { min: 600, max: 900 });
  assert.deepEqual(REGLAS.nota_breve.total, { min: 300, max: 400 });

  const fallaSinCriterio = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Infobae falla en el conteo de decretos de combustibles',
      bajada: 'El conteo no coincide con los registros del Boletín Oficial.',
      parrafos: validNotaParrafos,
    },
    {
      citas: [],
      hallazgoErrorComprobado: true,
      criterioMedioExplicito: false,
      textoNotas: 'Boletín Oficial combustibles',
    },
  );
  assert.equal(fallaSinCriterio.ok, false);
  assert.ok(fallaSinCriterio.errores.some((e) => /no coincide con X/i.test(e)));

  const yerraSinPruebas = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Ámbito yerra en el cálculo de reservas brutas',
      bajada: 'Diferencia frente al informe monetario del BCRA.',
      parrafos: validNotaParrafos,
    },
    {
      citas: [],
      hallazgoErrorComprobado: true,
      pruebasRobustezSuperadas: false,
      textoNotas: 'BCRA reservas brutas',
    },
  );
  assert.equal(yerraSinPruebas.ok, false);
  assert.ok(yerraSinPruebas.errores.some((e) => /10 pruebas de robustez/i.test(e)));

  const patronRepetido = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Infobae acierta en la vigencia, pero diverge en el conteo',
      bajada: 'El Decreto 1525/2026 prorroga los montos fijos.',
      parrafos: validNotaParrafos,
    },
    {
      citas: [],
      titularesRecientes7d: ['Clarín acierta en el monto, pero omite el anexo'],
      textoNotas: 'Decreto 1525/2026',
    },
  );
  assert.equal(patronRepetido.ok, false);
  assert.ok(patronRepetido.errores.some((e) => /acierta, pero/i.test(e)));

  // "Poder Ejecutivo" no debe disparar falso positivo de persona sin verificar
  const poderEjecutivoOk = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'El Poder Ejecutivo prorrogó montos de combustibles',
      bajada: 'La norma fue publicada en el Boletín Oficial.',
      parrafos: validNotaParrafos,
    },
    { citas: [], textoNotas: 'Poder Ejecutivo Boletín Oficial' },
  );
  assert.equal(poderEjecutivoOk.ok, true);
});

test('6 reglas estrictas adicionales: ficha de pieza, cotejo textual, incidencias, causas sin fuente, sin_hallazgos y Qué quedó afuera', async () => {
  const { hasVerifiedOmissions } = await import('../src/lib/public-reports');

  // 1. No se audita pieza sin enlazarla en ficha de fuentes (cobertura_analizada con URL, medio, fecha, titular exacto)
  const sinCobertura = evaluateInformeForPublication({
    informe: { id: 'inf-nocov', titulo: 'T', formato: 'nota_breve', genero: 'noticia_dura', genero_pieza: 'noticia_dura', bajada: 'B', analisis: '{}' },
    notas: {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      genero_pieza: 'noticia_dura',
      observaciones: ['Obs 1 larga para cumplir 15 chars.', 'Obs 2 larga para cumplir 15 chars.', 'Obs 3 larga para cumplir 15 chars.'],
      que_falta: 'Descripción de al menos veinte caracteres sobre omisión.',
      editor: 'Israel Sarmiento',
    },
    fuentes: [
      {
        url: 'https://www.indec.gob.ar/doc',
        clase: 'fuente_primaria',
        titulo_corto: 'Informe INDEC',
        organismo_o_medio: 'INDEC',
        fecha_documento: '2026-12-24',
        revisada_por: 'Israel Sarmiento',
        revisada_en: '2026-12-24T10:00:00Z',
      },
    ],
    citas: [],
    cifras: [],
    criticas: [
      {
        que_afirma_nota: 'Afirma dato en la pieza analizada.',
        cita_texto: 'cifra de ejemplo exacta',
        cita_url: 'https://www.clarin.com/nota',
        dato_correcto: 'Dato correcto verificado en documento primario.',
        fuente_donde_se_comprueba: 'https://www.indec.gob.ar/doc',
        es_error_factual_verificable: false,
      },
    ],
    recentOutlets: [],
    aperturasPrevias: [],
  });
  assert.equal(sinCobertura.ok, false);
  if (!sinCobertura.ok) {
    assert.ok(sinCobertura.validationErrors.some((e) => /cobertura_analizada/i.test(e)));
  }

  // 2. Cotejo textual de titular y cita de la pieza contra la versión vista + 5. Solo confirmar cifras -> sin_hallazgos
  const docUrl = 'https://www.indec.gob.ar/uploads/informesdeprensa/emae_12_26.html';
  const pieceUrl = 'https://www.infobae.com/economia/2026/12/24/actividad-economica/';
  const pieceHtml =
    '<html><body><h1>Actividad económica cayó 0,5% en octubre según el INDEC</h1><p>El informe oficial confirmó que la actividad registró una baja mensual de 0,5% en octubre y que el sector industrial cayó 2,1% en el período de referencia analizado por los economistas consultados en la jornada.</p></body></html>';
  const docHtml = '<html><body>Informe técnico EMAE octubre: variación mensual -0,5%, industria -2,1% e incidencia -0,35 p.p.</body></html>';
  const fetcher: typeof fetch = async (u) => {
    const s = String(u);
    if (s === pieceUrl) return new Response(pieceHtml, { status: 200 });
    return new Response(docHtml, { status: 200 });
  };

  // Titular y cita que NO coinciden textualmente se rechazan/invalidan
  const mismatchRes = await ejecutarControlesPostVerificacion(
    {
      fuentes: [
        { url: docUrl, clase: 'fuente_primaria', organismo: 'INDEC', fecha_documento: '2026-12-23' },
        { url: pieceUrl, clase: 'cobertura_analizada', organismo: 'Infobae', fecha_documento: '2026-12-24' },
      ],
      libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: docUrl, ubicacion: 'Cuadro 1', cita_corta: null, dato: 'Caída mensual 0,5%' }, estado: 'documentado', nota: '' }],
      cifras: [],
      hallazgos: [
        {
          tipo: 'error_factual',
          afirmacion_id: 'A1',
          cita_pieza: 'texto inventado que no existe en la nota',
          dato_correcto: 'La variación oficial fue -0,5%.',
          fuente_url: docUrl,
          gravedad: 'media',
        },
      ],
      veredicto: 'con_hallazgos',
    },
    {
      publicadoSegunMedio: '2026-12-24',
      urlPieza: pieceUrl,
      titularPieza: 'Titular distinto que no coincide con la nota',
      verificarPiezaTextualmente: true,
      fetcher,
      skipDnsLookup: true,
    },
  );
  assert.ok(mismatchRes.erroresControl.some((e) => /Titular de la pieza auditada no coincide/i.test(e)));
  assert.equal(mismatchRes.hallazgos[0]?.validado_en_codigo, false);
  assert.match(mismatchRes.hallazgos[0]?.motivo_invalidacion ?? '', /cotejo textual/i);

  // Solo confirmar cifras (consistente, sin discrepancia relevante) -> sin_hallazgos
  const soloConsistente = await ejecutarControlesPostVerificacion(
    {
      fuentes: [
        { url: docUrl, clase: 'fuente_primaria', organismo: 'INDEC', fecha_documento: '2026-12-23' },
        { url: pieceUrl, clase: 'cobertura_analizada', organismo: 'Infobae', fecha_documento: '2026-12-24' },
      ],
      libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: docUrl, ubicacion: 'Cuadro 1', cita_corta: null, dato: 'Caída mensual 0,5%' }, estado: 'documentado', nota: '' }],
      cifras: [],
      hallazgos: [
        {
          tipo: 'consistente',
          afirmacion_id: 'A1',
          dato_correcto: 'La nota reproduce correctamente la caída de 0,5%.',
          fuente_url: docUrl,
          gravedad: 'media',
        },
      ],
      veredicto: 'con_hallazgos',
    },
    { publicadoSegunMedio: '2026-12-24', fetcher, skipDnsLookup: true },
  );
  assert.equal(soloConsistente.sinHallazgos, true);
  assert.match(soloConsistente.motivoSinHallazgos ?? '', /sin_hallazgos/i);

  // 3. Para juzgar "lideraron las bajas", exigir incidencias (p.p.), no variaciones porcentuales simples
  const lideroSinIncidencia = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Contraste del informe industrial del INDEC',
      bajada: 'Revisión de variaciones sectoriales frente al cuadro oficial.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} Textiles y pesca lideraron las bajas con caídas de 12 % en el mes.`,
        validNotaParrafos[2]!,
        validNotaParrafos[3]!,
      ],
    },
    { citas: [], textoNotas: 'INDEC 12 %' },
  );
  assert.equal(lideroSinIncidencia.ok, false);
  assert.ok(lideroSinIncidencia.errores.some((e) => /incidencias/i.test(e)));

  const lideroConIncidencia = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Contraste del informe industrial del INDEC',
      bajada: 'Revisión de incidencias sectoriales frente al cuadro oficial.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} Industria manufacturera lideró las bajas al aportar una incidencia de 0,4 puntos porcentuales frente al 12 % sectorial.`,
        validNotaParrafos[2]!,
        validNotaParrafos[3]!,
      ],
    },
    { citas: [], textoNotas: 'INDEC 0,4 12 % puntos porcentuales incidencia' },
  );
  assert.equal(lideroConIncidencia.ok, true);

  // 4. Prohibido atribuir causas (estacionales, metodológicas) sin cita de la fuente
  const causaSinCita = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Contraste de actividad económica oficial',
      bajada: 'Datos verificados en el informe del INDEC.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} La caída mensual se explica por factores estacionales del trimestre.`,
        validNotaParrafos[2]!,
        validNotaParrafos[3]!,
      ],
    },
    { citas: [], textoNotas: 'INDEC' },
  );
  assert.equal(causaSinCita.ok, false);
  assert.ok(causaSinCita.errores.some((e) => /Atribución causal sin fuente/i.test(e)));

  const causaConCita = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Contraste de actividad económica oficial',
      bajada: 'Datos verificados en el informe del INDEC.',
      parrafos: [
        validNotaParrafos[0]!,
        `${validNotaParrafos[1]} Según el informe técnico del INDEC, la baja respondió a factores estacionales: «caída vinculada a paradas estacionales programadas».`,
        validNotaParrafos[2]!,
        validNotaParrafos[3]!,
      ],
    },
    {
      citas: [{ texto: 'caída vinculada a paradas estacionales programadas', url: docUrl }],
      evidenciasRespaldadas: ['INDEC'],
      textoNotas: 'INDEC caída vinculada a paradas estacionales programadas',
    },
  );
  assert.equal(causaConCita.ok, true);

  // 6. Sección "Qué quedó afuera" solo se muestra cuando existen omisiones verificadas
  assert.equal(hasVerifiedOmissions({ queFalta: '', omisionesVerificadas: [] }), false);
  assert.equal(hasVerifiedOmissions({ queFalta: 'Sin omisiones verificadas.' }), false);
  assert.equal(hasVerifiedOmissions({ queFalta: 'Contraste documental enlazado.' }), false);
  assert.equal(
    hasVerifiedOmissions({
      queFalta: 'Omite la incidencia sectorial en p.p.',
      omisionesVerificadas: ['Omite la incidencia sectorial en p.p.'],
    }),
    true,
  );
});

test('Protocolo Maestro: bloqueo de madrugada ART, 14 pruebas, ficha de 7 puntos y subida a 2/día solo sin correcciones', async () => {
  const { FichaAprobacion7Schema, PruebasRobustez14Schema } = await import('../src/lib/pipeline/schemas');

  // Nunca de madrugada ART (04:30 UTC = 01:30 ART)
  const madrugadaArt = evaluatePublicationCadence([], {
    now: new Date('2026-12-27T04:30:00Z'),
    enforceArtPublishHours: true,
  });
  assert.equal(madrugadaArt.allowed, false);
  assert.equal(madrugadaArt.isOvernightArt, true);
  assert.match(madrugadaArt.blockedReasons[0] ?? '', /madrugada/i);

  // Horario fijo 12:00 ART (15:00 UTC) pasa
  const mediodiaArt = evaluatePublicationCadence([], {
    now: new Date('2026-12-27T15:00:00Z'),
    enforceArtPublishHours: true,
  });
  assert.equal(mediodiaArt.allowed, true);
  assert.equal(mediodiaArt.isOvernightArt, false);

  // Fase objetivo solo sube a 2/día si recentCorrections7d === 0
  const conUnaCorreccion = evaluatePublicationCadence(['2026-12-27T15:00:00Z'], {
    now: new Date('2026-12-27T21:00:00Z'),
    phase: 'objetivo',
    recentCorrections7d: 1,
  });
  assert.equal(conUnaCorreccion.allowed, false);
  assert.equal(conUnaCorreccion.effectiveMaxPerDay, 1);

  // Ficha de 7 puntos rechaza ficha de solo 5 puntos bajo protocolo_maestro
  const fichaSolo5 = FichaAprobacion7Schema.safeParse({
    hallazgo_y_prueba: 'Hallazgo probado con documento oficial.',
    tres_sensibles: [{ dato_o_cita: 'Dato clave', fuente_url: 'https://www.indec.gob.ar/doc', ubicacion: 'Cuadro 1' }],
    resumen_14_pruebas: '14/14 pruebas superadas con scripts.',
    mejor_objecion_y_respuesta: 'Objeción y respuesta con evidencia.',
    no_verificado: 'No aplica.',
  });
  assert.equal(fichaSolo5.success, false);

  // 14 pruebas completas pasan PruebasRobustez14Schema
  const pOk = { resultado: 'pasa' as const, evidencia: 'Verificado con código y fuente primaria.' };
  const pruebas14 = PruebasRobustez14Schema.safeParse({
    calendario: pOk,
    aritmetica: pOk,
    anacronismo: pOk,
    unidades: pOk,
    criterio_medio: pOk,
    origen: pOk,
    convencion: pOk,
    revisiones: pOk,
    version: pOk,
    definiciones: pOk,
    materialidad: pOk,
    disponibilidad: pOk,
    causas: pOk,
    reproducibilidad: pOk,
  });
  assert.equal(pruebas14.success, true);

  // approveExecutionAndPublish bloquea bajo protocolo_maestro=true si faltan puntos 6 y 7 de la ficha
  const repoMaestroSin7: Partial<PipelineRepository> = {
    async listRecentPublishedOutlets() { return []; },
    async getExecutionFull() {
      return {
        execution: {
          id: 'ex-m1',
          slug_informe: 'informe-maestro-test',
          estado: 'pendiente_humano' as const,
          etapa: 5,
          ciclos: 1,
          url_pieza: 'https://www.lanacion.com.ar/economia/nota/',
          url_canonica: 'https://www.lanacion.com.ar/economia/nota/',
          url_hash: 'h',
          medio: 'LA NACION',
          medio_slug: 'la-nacion',
          publicado_segun_medio: '2026-12-24',
          visto_por_sistema: '2026-12-24T12:00:00Z',
          observaciones_editor: ['Obs 1'],
          citas_editor: [],
          fuentes_editor: [],
          genero: 'noticia_dura' as const,
          titular_pieza: 'Titular',
          encuadre: {
            protocolo_maestro: true,
            ficha_aprobacion: {
              hallazgo_y_prueba: 'Hallazgo probado con documento oficial.',
              tres_sensibles: [{ dato_o_cita: 'Dato', fuente_url: 'https://www.indec.gob.ar/doc', ubicacion: 'Cuadro 1' }],
              resumen_14_pruebas: '14 pruebas superadas.',
              mejor_objecion_y_respuesta: 'Objeción y respuesta.',
              no_verificado: 'Ninguno.',
            },
          },
          lectura_automatica: false,
          robots_permitido: true,
          tokens_por_clave: {},
          errores: [],
          motivo_cierre: null,
          pausa_clave_rol: null,
          pausa_motivo: null,
          informe_id: null,
          aprobado_por: null,
          aprobado_en: null,
          creado_en: '2026-12-24T12:00:00Z',
          actualizado_en: '2026-12-24T12:00:00Z',
        },
        afirmaciones: [],
        controles: {
          libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: 'https://www.indec.gob.ar/doc', ubicacion: 'Cuadro 1', cita_corta: null, dato: 'Dato' }, estado: 'documentado' as const, nota: '', validado_en_codigo: true, motivo_invalidacion: null }],
          cifras: [],
          fuentes: [{ url: 'https://www.indec.gob.ar/doc', clase: 'fuente_primaria' as const, organismo: 'INDEC', fecha_documento: '2026-12-24', http_status: 200, dominio_plausible: true, visto_por_sistema: '2026-12-24T12:00:00Z', publicado_segun_medio: '2026-12-24', publicado_verificado: null }],
          hallazgos: [{ tipo: 'error_factual' as const, afirmacion_id: 'A1', cita_pieza: 'dato', dato_correcto: 'Dato real', fuente_url: 'https://www.indec.gob.ar/doc', gravedad: 'media' as const, validado_en_codigo: true, motivo_invalidacion: null }],
          documentoClaveInaccesible: false,
          documentosInaccesibles: [],
          etiquetaRecomendada: 'Informe verificado' as const,
          sinHallazgos: false,
          motivoSinHallazgos: null,
          erroresControl: [],
        },
        borradores: [{ id: 'b1', version: 1, formato: 'nota_breve' as const, titulo: 'T', bajada: 'B', parrafos: validNotaParrafos, modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
        auditorias: [{ id: 'a1', borrador_id: 'b1', ciclo: 1, veredicto: 'aprobado' as const, puntajes: { fidelidad: 9, neutralidad: 9, cautela: 9, aporte: 9, fuentes: 9, claridad: 9 }, problemas: [], objeciones_fuertes: [], instrucciones_correccion: [], resumen_para_dueno: 'OK', modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
        notas_humanas: [],
      };
    },
  };
  const blocked7 = await approveExecutionAndPublish(
    { ejecucionId: 'ex-m1', aprobadorNombre: 'Israel Sarmiento' },
    { repo: repoMaestroSin7 as PipelineRepository, now: () => new Date('2026-12-27T15:00:00Z') },
  );
  assert.equal(blocked7.ok, false);
  assert.match(blocked7.error ?? '', /7 puntos/i);
});



