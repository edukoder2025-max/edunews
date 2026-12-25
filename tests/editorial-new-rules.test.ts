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

test('Regla 4: si un documento clave no pudo abrirse no se usa "Informe verificado"', async () => {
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

test('Regla 7: máximo 3 publicaciones por semana separadas al menos 24 horas (nunca varias en minutos)', async () => {
  const now = new Date('2026-12-25T12:00:00Z');

  // Publicar minutos después de la anterior falla
  const minutesAfter = evaluatePublicationCadence(['2026-12-25T11:55:00Z'], { now });
  assert.equal(minutesAfter.allowed, false);
  assert.match(minutesAfter.blockedReasons[0] ?? '', /24 horas/);

  // 4ta publicación dentro de los 7 días (aunque hayan pasado >24h desde la última) falla
  const fourthInWeek = evaluatePublicationCadence(
    ['2026-12-24T10:00:00Z', '2026-12-22T10:00:00Z', '2026-12-20T10:00:00Z'],
    { now },
  );
  assert.equal(fourthInWeek.allowed, false);
  assert.equal(fourthInWeek.publishedInLast7Days, 3);
  assert.match(fourthInWeek.blockedReasons[0] ?? '', /máximo 3 por semana/i);

  // 2 publicaciones en la semana separadas > 24h permiten una 3ra
  const allowedThird = evaluatePublicationCadence(
    ['2026-12-24T10:00:00Z', '2026-12-22T10:00:00Z', '2026-12-10T10:00:00Z'],
    { now },
  );
  assert.equal(allowedThird.allowed, true);
  assert.equal(allowedThird.publishedInLast7Days, 2);

  // evaluateInformeForPublication también bloquea si hay otra publicación hace 5 minutos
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
      { id: 'inf-prev-1', publishedAt: '2026-12-25T11:55:00Z', outlets: ['Perfil'] },
      { id: 'inf-prev-2', publishedAt: '2026-12-10T10:00:00Z', outlets: ['Infobae'] },
      { id: 'inf-prev-3', publishedAt: '2026-12-08T10:00:00Z', outlets: ['Ámbito'] },
    ],
    aperturasPrevias: [],
    now,
  });
  assert.equal(pubGuard.ok, false);
  if (!pubGuard.ok) {
    assert.ok(pubGuard.validationErrors.some((e) => /24 horas/i.test(e)));
  }

  // approveExecutionAndPublish bloquea por cadencia <24h aunque todo lo demás esté completo
  const fakeRepo: Partial<PipelineRepository> = {
    async listRecentPublishedOutlets() {
      return [{ id: 'pub-1', publishedAt: '2026-12-25T11:50:00Z', outlets: ['Clarín'] }];
    },
    async getExecutionFull() {
      return {
        execution: {
          id: 'ex-1',
          slug_informe: 'informe-test-cadence',
          estado: 'pendiente_humano',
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
          genero: 'noticia_dura',
          titular_pieza: 'Titular',
          encuadre: {},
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
          libro: [{ afirmacion_id: 'A1', evidencia: { fuente_url: 'https://www.indec.gob.ar/doc', ubicacion: 'Cuadro 1', cita_corta: null, dato: 'Dato' }, estado: 'documentado', nota: '', validado_en_codigo: true, motivo_invalidacion: null }],
          cifras: [],
          fuentes: [{ url: 'https://www.indec.gob.ar/doc', clase: 'fuente_primaria', organismo: 'INDEC', fecha_documento: '2026-12-24', http_status: 200, dominio_plausible: true, visto_por_sistema: '2026-12-24T12:00:00Z', publicado_segun_medio: '2026-12-24', publicado_verificado: null }],
          hallazgos: [{ tipo: 'consistente', afirmacion_id: 'A1', dato_correcto: 'Coincide', fuente_url: 'https://www.indec.gob.ar/doc', gravedad: 'media', validado_en_codigo: true, motivo_invalidacion: null }],
          documentoClaveInaccesible: false,
          documentosInaccesibles: [],
          etiquetaRecomendada: 'Informe verificado',
          sinHallazgos: false,
          motivoSinHallazgos: null,
          erroresControl: [],
        },
        borradores: [{ id: 'b1', version: 1, formato: 'nota_breve', titulo: 'T', bajada: 'B', parrafos: validNotaParrafos, modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
        auditorias: [{ id: 'a1', borrador_id: 'b1', ciclo: 1, veredicto: 'aprobado', puntajes: { fidelidad: 9, neutralidad: 9, cautela: 9, aporte: 9, fuentes: 9, claridad: 9 }, problemas: [], objeciones_fuertes: [], instrucciones_correccion: [], resumen_para_dueno: 'OK', modelo: 'm', prompt_version: 'v', creado_en: '2026-12-24T12:00:00Z' }],
        notas_humanas: [],
      };
    },
  };
  const pubBlocked = await approveExecutionAndPublish(
    { ejecucionId: 'ex-1', aprobadorNombre: 'Israel Sarmiento' },
    { repo: fakeRepo as PipelineRepository, now: () => now },
  );
  assert.equal(pubBlocked.ok, false);
  assert.match(pubBlocked.error ?? '', /24 horas/);
});
