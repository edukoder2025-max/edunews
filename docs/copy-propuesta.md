# Propuesta de textos y reposicionamiento — El Irónico

> **Estado:** APROBADO Y APLICADO en rama `rename/elironico` (capa de presentación únicamente).
> **Alcance:** solo textos, etiquetas, insignias (misma lógica condicional), portada, pie, páginas estáticas, metadatos, JSON-LD, tabla simple de correcciones (`public.correcciones` ya existente) y aviso mínimo `"Corregido el [fecha]"`. No se tocó el pipeline, los prompts, los validadores, las migraciones, los endpoints, los slugs ni el cuerpo de los informes publicados.

---

## 1. Decisiones finales confirmadas por el dueño

1. **Voz unificada en 1.ª persona singular + voseo rioplatense:** `avisame`, `escribime`, `cómo lo hago`, `comparo`, `uso IA`, `me puedo equivocar`. En el pie del sitio: **`Cómo lo hago`** → `/metodologia`.
2. **Identidad pública centralizada en `src/lib/seo-config.ts`:**
   - Nombre público: **`Israel Sarmiento`** (`DEFAULT_EDITORIAL_OWNER_NAME`).
   - Email público: **`edukoder2025@gmail.com`** (`DEFAULT_PUBLIC_CONTACT_EMAIL`, con override opcional `PUBLIC_CONTACT_EMAIL`). El correo personal queda fuera de todo el sitio público y del JSON-LD.
3. **Párrafo opcional `"Por qué existe"` en `/sobre`:** **oculto** en la página pública mientras `PUBLIC_ABOUT_WHY_TEXT` no esté definido. El marcador `[COMPLETAR POR EL EDITOR]` se muestra **únicamente** en `/admin` y en este documento.
4. **Textos legales (`/privacidad` y `/terminos`):** aprobados. **No** muestran aviso público de borrador. La nota **`Pendiente de revisión legal por el dueño`** queda **únicamente** en `/admin` y en este documento.
5. **Correcciones:** se conecta a la tabla existente `public.correcciones` (`estado = 'published'`) para alimentar `/correcciones` y mostrar el aviso neutro **`Corregido el [fecha]`** en `/informes/[fecha]` cuando corresponda. No promete registro automático ni plazos fijos.
6. **Publicidad y analítica:** desactivadas (`ADS_ENABLED = false`, sin scripts de analítica de terceros).

---

## 2. Notas internas pendientes del dueño (NO visibles en el sitio público)

- **`/sobre` · Por qué existe:** `[COMPLETAR POR EL EDITOR]` *(definir variable de entorno `PUBLIC_ABOUT_WHY_TEXT` cuando quieras mostrarlo).*
- **`/privacidad` y `/terminos`:** `Pendiente de revisión legal por el dueño` *(revisar antes de activar publicidad o analítica).*

---

## 3. Verificaciones de integridad

- **Lógica de insignias:** intacta (`hasVerifiedPrimarySources`, `hasVerifiedHumanReview`, `hasAccessibleKeyDocuments`). Solo cambió el texto visible a **`Contrastado con fuentes primarias`** con el botón/popover accesible **`¿Qué significa?`**.
- **Cuerpos y slugs de informes publicados:** sin cambios (verificados por hash SHA-256 antes y después contra Supabase).
- **Pipeline / prompts / validadores / DB / APIs:** sin modificaciones.
- **Despliegue de rama `rename/elironico`:** Vercel `edunews2` despliega esta rama únicamente como **Preview** (`target: null`), sin afectar producción (`elironico.com`).
