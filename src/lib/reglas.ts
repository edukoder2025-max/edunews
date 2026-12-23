export interface EditorialDataSource {
  id: string;
  outlet: string;
  source_url: string;
}
export interface CitedHeadline { headline: string; source_url: string; data_source_id: string; }
export interface CitedQuote { text: string; source_url: string; data_source_id: string; }
export interface FigureClaim { value: number; label: string; data_source_id: string; }
export interface OutletContribution {
  outlet: string;
  attributed_words: number;
  data_source_ids: string[];
  justification?: string;
  justification_data_source_ids?: string[];
}
export interface UnsupportedAccusation { claim: string; data_source_ids: string[]; }
export interface WeeklyEditorialDraft {
  title: string;
  report_text: string;
  comparison_text: string;
  changes: string[];
  data_sources: EditorialDataSource[];
  figures: FigureClaim[];
  cited_headlines: CitedHeadline[];
  quotes: CitedQuote[];
  outlet_contributions: OutletContribution[];
  accusations: UnsupportedAccusation[];
}
export interface EditorialIssue {
  code: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}
export interface EditorialValidation {
  valid: boolean;
  report_word_count: number;
  comparison_word_count: number;
  issues: EditorialIssue[];
}

const MAX_QUOTE_WORDS = 15;
const MAX_CHANGE_WORDS = 60;
const OUTLET_SHARE_LIMIT = 0.4;
// Unicode-aware boundaries are important for Spanish words with accented endings (e.g. "mintió").
const ACCUSATION_TERMS = /(?:^|[^\p{L}\p{N}])(?:minti[oó]|manipul[oó]|encubri[oó]|corrupci[oó]n|corrupt[oa]|fraude|fraudulent[oa]|estaf[aó]|censur[oó]|soborn[oó]|coime[oó]|deliberadamente|a sabiendas)(?=$|[^\p{L}\p{N}])/iu;
const NUMBER_TOKEN = /\d+(?:[.,]\d+)*(?:\s?%)?/gu;

export function editorialWordCount(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}
function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
function add(issues: EditorialIssue[], code: string, path: string, message: string, severity: 'error' | 'warning' = 'error') {
  issues.push({ code, path, message, severity });
}
function sourceIdsExist(ids: unknown, validIds: Set<string>): ids is string[] {
  return Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && validIds.has(id));
}
function normalizeNumber(value: string): string { return value.replace(/\s|%/g, '').replace(',', '.'); }
function normalizeClaim(value: string): string { return value.toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }

/** Deterministic editorial lint only; it does not establish truth or authorize publication. */
export function validateWeeklyEditorialDraft(draft: WeeklyEditorialDraft): EditorialValidation {
  const issues: EditorialIssue[] = [];
  const reportWords = editorialWordCount(draft.report_text);
  const comparisonWords = editorialWordCount(draft.comparison_text);
  const validSources = new Set<string>();
  const sourceById = new Map<string, EditorialDataSource>();

  if (!draft.title.trim()) add(issues, 'title_required', 'title', 'El informe necesita un título.');
  if (reportWords < 400 || reportWords > 900) add(issues, 'report_word_count', 'report_text', `El informe debe tener 400–900 palabras; tiene ${reportWords}.`);
  if (comparisonWords < 80 || comparisonWords > 200) add(issues, 'comparison_word_count', 'comparison_text', `La comparación debe tener 80–200 palabras; tiene ${comparisonWords}.`);

  for (const [index, source] of draft.data_sources.entries()) {
    if (!source.id || !source.outlet || !isHttpsUrl(source.source_url)) {
      add(issues, 'invalid_data_source', `data_sources.${index}`, 'Cada registro de fuente requiere ID, medio y URL HTTPS.');
      continue;
    }
    if (validSources.has(source.id)) add(issues, 'duplicate_data_source', `data_sources.${index}.id`, 'El ID del registro de fuente debe ser único.');
    validSources.add(source.id);
    sourceById.set(source.id, source);
  }

  for (const [index, figure] of draft.figures.entries()) {
    if (!Number.isFinite(figure.value) || !figure.label.trim() || !validSources.has(figure.data_source_id)) {
      add(issues, 'figure_without_data_source', `figures.${index}`, 'Cada cifra requiere una etiqueta y un registro de fuente válido.');
    }
  }
  const supportedNumbers = new Set(draft.figures
    .filter((figure) => Number.isFinite(figure.value) && validSources.has(figure.data_source_id))
    .map((figure) => normalizeNumber(String(figure.value))));
  const prose: Array<[string, string]> = [
    ['title', draft.title],
    ['report_text', draft.report_text],
    ['comparison_text', draft.comparison_text],
    ...draft.changes.map((text, index) => [`changes.${index}`, text] as [string, string]),
  ];
  for (const [path, text] of prose) {
    for (const token of text.match(NUMBER_TOKEN) ?? []) {
      if (!supportedNumbers.has(normalizeNumber(token))) add(issues, 'unbacked_figure', path, `La cifra “${token}” no está respaldada por una figura enlazada a un registro de fuente.`);
    }
  }

  for (const [index, cited] of draft.cited_headlines.entries()) {
    const source = sourceById.get(cited.data_source_id);
    if (!cited.headline.trim() || !isHttpsUrl(cited.source_url) || !source || source.source_url !== cited.source_url) {
      add(issues, 'headline_citation_required', `cited_headlines.${index}`, 'El titular debe enlazar a la URL exacta presente en los registros de fuentes proporcionados.');
    }
  }
  for (const [index, quote] of draft.quotes.entries()) {
    const source = sourceById.get(quote.data_source_id);
    if (!quote.text.trim() || !isHttpsUrl(quote.source_url) || !source || source.source_url !== quote.source_url) {
      add(issues, 'quote_citation_required', `quotes.${index}`, 'Cada cita requiere la URL exacta de un registro de fuente proporcionado.');
    }
    const words = editorialWordCount(quote.text);
    if (words > MAX_QUOTE_WORDS) add(issues, 'quote_too_long', `quotes.${index}`, `Las citas fuera de los titulares no pueden superar 15 palabras; tiene ${words}.`);
  }
  for (const [index, change] of draft.changes.entries()) {
    const words = editorialWordCount(change);
    if (words > MAX_CHANGE_WORDS) add(issues, 'change_too_long', `changes.${index}`, `Cada nota de cambio admite hasta 60 palabras; tiene ${words}.`);
  }

  let attributedWords = 0;
  for (const [index, contribution] of draft.outlet_contributions.entries()) {
    attributedWords += contribution.attributed_words;
    if (!contribution.outlet.trim() || !Number.isSafeInteger(contribution.attributed_words) || contribution.attributed_words < 0 ||
        !sourceIdsExist(contribution.data_source_ids, validSources)) {
      add(issues, 'invalid_outlet_contribution', `outlet_contributions.${index}`, 'La proporción por medio requiere un conteo y registros de fuentes válidos.');
      continue;
    }
    if (!contribution.data_source_ids.some((id) => sourceById.get(id)?.outlet === contribution.outlet)) {
      add(issues, 'outlet_source_mismatch', `outlet_contributions.${index}`, 'El medio debe coincidir con al menos una de las fuentes atribuidas.');
    }
    if (contribution.attributed_words / Math.max(reportWords, 1) > OUTLET_SHARE_LIMIT) {
      const justified = typeof contribution.justification === 'string' && contribution.justification.trim().length >= 20 &&
        sourceIdsExist(contribution.justification_data_source_ids, validSources);
      if (!justified) add(issues, 'outlet_share_over_limit', `outlet_contributions.${index}`, 'Un medio supera el 40% del informe sin justificación enlazada a evidencia.');
      else add(issues, 'outlet_share_exception', `outlet_contributions.${index}`, 'La concentración supera 40%; la excepción requiere revisión humana.', 'warning');
    }
  }
  if (attributedWords > reportWords) add(issues, 'outlet_word_count_exceeds_report', 'outlet_contributions', 'Las palabras atribuidas no pueden superar la extensión del informe.');

  for (const [index, [path, text]] of prose.entries()) {
    if (!ACCUSATION_TERMS.test(text)) continue;
    const normalizedText = normalizeClaim(text);
    const matching = draft.accusations.some((accusation) => {
      const claim = normalizeClaim(accusation.claim);
      return claim && normalizedText.includes(claim) && sourceIdsExist(accusation.data_source_ids, validSources);
    });
    if (!matching) add(issues, 'unsupported_accusation', path, 'Se detectó una posible acusación sin un reclamo coincidente y fuentes declaradas; reformular o enviar a revisión humana.');
    else add(issues, 'accusation_human_review', `text.${index}`, 'Las referencias declaradas no verifican la acusación automáticamente; requiere comprobación humana independiente.', 'warning');
  }
  for (const [index, accusation] of draft.accusations.entries()) {
    if (!accusation.claim.trim() || !sourceIdsExist(accusation.data_source_ids, validSources)) {
      add(issues, 'unsupported_accusation', `accusations.${index}`, 'Acusación sin respaldo declarado: retirar o reformular; no se habilita el borrador.');
    }
  }

  return { valid: !issues.some((issue) => issue.severity === 'error'), report_word_count: reportWords, comparison_word_count: comparisonWords, issues };
}
