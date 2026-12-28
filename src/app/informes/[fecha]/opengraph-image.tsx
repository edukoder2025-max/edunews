import { ImageResponse } from 'next/og';

type Props = { params: Promise<{ fecha: string }> };
export const runtime = 'edge';
export const alt = 'El Irónico · informe editorial';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function ReportOpenGraphImage({ params }: Props) {
  const { fecha } = await params;
  const label = `Informe · ${fecha}`;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '72px', background: '#f6f3ec', color: '#141413', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 24, letterSpacing: 5 }}>
        <span style={{ display: 'flex', width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, background: '#e0482b', color: '#fff', fontSize: 22, letterSpacing: 0 }}>EI</span>
        <span>EL IRÓNICO</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', fontSize: 60, fontWeight: 700, lineHeight: 1.05 }}>{label}</div>
        <div style={{ display: 'flex', fontSize: 25, color: '#6c6860' }}>Contraste de noticias con documentos oficiales</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #dbd5c8', paddingTop: 20, fontSize: 16, letterSpacing: 3 }}>
        <span>LECTURA DE CONTRASTE</span>
        <span>ELIRONICO.COM</span>
      </div>
    </div>,
    { ...size },
  );
}
