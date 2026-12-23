'use client';
export type RankingPeriod = 'today' | '7d' | '30d';
export function PeriodSelector({ value, onChange }: { value: RankingPeriod; onChange: (value: RankingPeriod) => void }) {
  const options: Array<[RankingPeriod, string]> = [['today', 'Hoy'], ['7d', '7 días'], ['30d', '30 días']];
  return <div className="controls" role="group" aria-label="Período del ranking">{options.map(([period, label]) => <button key={period} className="period-button" type="button" aria-pressed={value === period} onClick={() => onChange(period)}>{label}</button>)}</div>;
}
