import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = 'El Irónico — lectura crítica de las noticias';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '72px', background: '#f6f3ec', color: '#141413', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 24, letterSpacing: 5 }}>
        <span style={{ display: 'flex', width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, background: '#e0482b', color: '#fff', fontSize: 22, letterSpacing: 0 }}>EI</span>
        <span>EL IRÓNICO</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 62, fontWeight: 700, lineHeight: 1.05 }}>
          <span>Leer también</span>
          <span>cómo se cuenta.</span>
        </div>
        <div style={{ display: 'flex', fontSize: 25, color: '#6c6860' }}>Un lector contrasta noticias con documentos oficiales</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #dbd5c8', paddingTop: 20, fontSize: 16, letterSpacing: 3 }}>
        <span>LECTURA DE CONTRASTE · IA DECLARADA</span>
        <span>ELIRONICO.COM</span>
      </div>
    </div>,
    { ...size },
  );
}
