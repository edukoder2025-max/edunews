import { ImageResponse } from 'next/og';

type Props = { params: Promise<{ fecha: string }> };
export const runtime = 'edge';
export const alt = 'El Irónico · plantilla de informe';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function ReportOpenGraphImage({ params }: Props) {
  const { fecha } = await params;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '72px', background: '#f2efe8', color: '#171715', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 24, letterSpacing: 5 }}><span style={{ display: 'flex', width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, background: '#ee573b', color: '#fff', fontSize: 22, letterSpacing: 0 }}>EI</span> EL IRÓNICO</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><div style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.05 }}>Informe · {fecha}</div><div style={{ fontSize: 25, color: '#77736c' }}>Plantilla de demostración · no publicado</div></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #d4d0c7', paddingTop: 20, fontSize: 16, letterSpacing: 3 }}><span>SIN COBERTURA PUBLICADA</span><span>ELIRONICO.COM</span></div>
    </div>,
    { ...size },
  );
}
