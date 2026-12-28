import { ImageResponse } from 'next/og';
import { getPublishedInformeBySlug, reportExcerpt } from '@/lib/public-reports';

type Props = { params: Promise<{ fecha: string }> };
export const alt = 'El Irónico · informe';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, '').trimEnd()}…`;
}

export default async function ReportOpenGraphImage({ params }: Props) {
  const { fecha } = await params;
  const report = await getPublishedInformeBySlug(fecha);
  const title = report?.title ? clampText(report.title, 110) : `Informe · ${fecha}`;
  const subtitle = report?.bajada || report?.reportText
    ? clampText(report.bajada || reportExcerpt(report.reportText, 140), 140)
    : 'Contraste de noticias con documentos oficiales';
  const fontSize = title.length > 65 ? 46 : 56;

  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '68px 72px', background: '#f6f3ec', color: '#141413', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 24, letterSpacing: 5 }}>
        <span style={{ display: 'flex', width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, background: '#e0482b', color: '#fff', fontSize: 22, letterSpacing: 0 }}>EI</span>
        <span>EL IRÓNICO</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', fontSize, fontWeight: 700, lineHeight: 1.1 }}>{title}</div>
        <div style={{ display: 'flex', fontSize: 24, color: '#59554d', lineHeight: 1.35 }}>{subtitle}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #dbd5c8', paddingTop: 20, fontSize: 16, letterSpacing: 3 }}>
        <span>LECTURA DE CONTRASTE · IA DECLARADA</span>
        <span>ELIRONICO.COM</span>
      </div>
    </div>,
    { ...size },
  );
}
