const SAFE_PUBLICATION_ID = /^[A-Za-z0-9_-]{4,64}$/;

/** Reads the public Google Reader Revenue Manager / SWG publication ID if valid. */
export function getGoogleSwgPublicationId(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID?.trim();
  if (!raw || !SAFE_PUBLICATION_ID.test(raw)) return null;
  return raw;
}

export function isGoogleDonationsConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(getGoogleSwgPublicationId(env));
}

/** Builds the SWG Basic initialization snippet for a validated publication ID. */
export function buildSwgInitSnippet(publicationId: string): string {
  const clean = publicationId.trim();
  if (!SAFE_PUBLICATION_ID.test(clean)) {
    throw new Error('Invalid Google SWG publication ID');
  }
  const productId = JSON.stringify(`${clean}:openaccess`);
  return `(self.SWG_BASIC = self.SWG_BASIC || []).push(function(basicSubscriptions) { basicSubscriptions.init({ type: "NewsArticle", isPartOfType: ["Product"], isPartOfProductId: ${productId}, clientOptions: { theme: "light", lang: "es-419" } }); });`;
}
