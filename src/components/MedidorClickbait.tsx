export function clickbaitBand(score: number): { label: string; color: string } {
  if (score <= 30) return { label: 'Bajo', color: 'green' };
  if (score <= 60) return { label: 'Moderado', color: 'yellow' };
  if (score <= 80) return { label: 'Elevado', color: 'orange' };
  return { label: 'Muy elevado', color: 'red' };
}
export function MedidorClickbait({ score, compact = false }: { score: number; compact?: boolean }) {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)));
  const band = clickbaitBand(safeScore);
  return <span className={`score-meter score-${band.color}${compact ? ' score-compact' : ''}`} aria-label={`Puntaje de clickbait ${safeScore} de 100, nivel ${band.label}`}>
    <span className="score-value">{safeScore}</span><span className="score-scale">/100</span>{!compact && <span className="score-label">{band.label}</span>}
  </span>;
}
