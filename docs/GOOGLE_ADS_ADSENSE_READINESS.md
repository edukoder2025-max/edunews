# Google Ads / AdSense readiness gate

**Research checked:** 2026-12-08 (official Google Help pages). This is a pre-launch checklist, not an approval, legal opinion, or promise that Google will accept the site or ads.

## Current release gate

- Keep site access restricted to Vercel Preview; do not make the site public or target it with campaigns before an explicitly approved production release.
- Keep ad code disabled (`ADS_ENABLED = false`). Do not insert AdSense tags, publisher IDs, ad requests, consent vendor scripts, or live ad placements until Israel has an approved publisher account and separately authorizes configuration.
- Keep editorial source discovery / ingestion / publishing off. A private mock or metadata-only radar is not public editorial content.
- Do not treat placeholder screens, synthetic text, empty reports, or reserved ad space as a launch-ready destination. Remove or replace every demo indicator with useful, original, reviewed material before Ads/AdSense review.

## Google Ads destination checklist (before any campaign)

- [ ] The final and mobile destination URLs work, return successful responses to normal browsers and Google AdsBot, and do not vary misleadingly by device, crawler, redirect, or geography.
- [ ] Destination is accessible in the campaign's targeted location and does not require an unavailable login or block crawling.
- [ ] Site and page work on common browsers and mobile devices; navigation is clear, safe, and not obstructed by downloads, abusive ad experiences, or confusing overlays.
- [ ] Display URL, final URL, mobile URL, and actual landing destination match; any subdomain clearly identifies this site.
- [ ] Landing page contains genuinely useful, coherent, unique content—not a blank/coming-soon page, copied/scraped material, a bridge page, or a page primarily made to show ads.
- [ ] The ad's promise is fulfilled on the landing page, and publisher identity/purpose are not misleading.
- [ ] Recheck the live Google Ads Destination Requirements and Insufficient Original Content policies immediately before campaign submission; policy adjudication is Google's.

## AdSense / publisher checklist (before requesting review or showing code)

- [ ] Site has substantial, original, useful editorial work and clear purpose. Do not mirror, frame, scrape, or republish third-party work; title/link metadata used privately for research is not a license to publish the source material.
- [ ] Review every public page against current Google Publisher Policies, including intellectual-property, prohibited-content, deceptive-practices, and user-experience requirements. Remove demo/synthetic content and empty/thin routes from the public site or keep them blocked from public access until genuinely useful content exists.
- [ ] Publish a truthful privacy notice before ad tech is enabled. Google's required-content guidance says it must disclose Google's and other relevant third-party vendors' use of cookies / identifiers for ads, including personalized advertising based on users' visits, and explain relevant opt-out choices. Name/link additional vendors if they are used.
- [ ] Assess applicable privacy/cookie-consent laws and implement a consent mechanism where required. Do not assume the US-oriented Google policy page alone satisfies Argentine or other applicable law.
- [ ] Keep ads clearly distinguishable from editorial content and site navigation; never encourage clicks, create artificial impressions, or put ads in misleading placements or non-content pages.
- [ ] Use only an account and publisher/ad unit configuration controlled by the owner; configure any required domain verification / authorized inventory records (such as ads.txt) from the real account, and test that serving remains disabled until explicitly approved.
- [ ] After approval and separate owner authorization, test ad loading, consent choices, page performance, mobile layout, and policy compliance; do not click own ads or ask others to do so.

## Evidence / test plan

- Automated CI should assert `ADS_ENABLED` is hard false, public pages remain noindex/robots-blocked while in Preview, newsletter and other forms do not collect data, and no ad provider script/ID is included. Existing `phase6-contract.test.ts` already asserts a hard-disabled ad constant and reserved-space placeholder; extend those assertions before any advertising change.
- In protected Preview, inspect page source and network requests: no Google ad scripts, ad calls, analytics, consent vendors, or collection endpoints; check the admin API has no publication operation.
- Before a separately authorized public launch, test representative routes on mobile/desktop, keyboard/accessibility, HTTPS, links, errors, redirects, page speed, robots/sitemap and AdsBot accessibility. Verify the exact campaign final URL and content; keep private admin routes/data inaccessible to crawlers.
- Obtain owner approval and account review before changing any launch or monetization gate. Passing internal checks does not guarantee Google approval or campaign acceptance.

## Official sources consulted

- [AdSense Program policies](https://support.google.com/adsense/answer/48182?hl=en)
- [Google Publisher Policies](https://support.google.com/adsense/answer/10502938?hl=en)
- [AdSense required content / privacy policy disclosures](https://support.google.com/adsense/answer/1348695?hl=en)
- [Google Ads Destination Requirements](https://support.google.com/adspolicy/answer/6368661?hl=en)
- [Google Ads: Insufficient original content](https://support.google.com/adspolicy/answer/16427718?hl=en)

## Research refresh (2026-12-08, official Google Help)

The checklist above remains a pre-launch gate. The current official pages make these specific checks explicit:

- AdSense eligibility requires owning content that is high-quality, original, attracts an audience, complies with program policies, and access to the site's HTML source; Google also requires applicants to be 18 or older. Eligibility is not an assurance of approval.
- Google Ads destinations must work on common browsers/devices, be crawlable by AdsBot and accessible in target locations; the display/final/mobile URLs must match the destination, and the landing page must be useful, navigable, and offer original value rather than scraped/replicated content or an ad-first/bridge page.
- AdSense privacy disclosures must explain Google's and other used vendors' advertising-cookie practices and relevant opt-out choices. For users in the EEA, UK, and Switzerland, Google describes consent/disclosure requirements and a consent-gathering flow; assess local law separately before any ad tech is enabled.
- Ad implementations must not encourage clicks, create artificial impressions, or obscure the distinction between ads and editorial/navigation. Do not add any live ad code until owner account approval and separate authorization.

Official pages rechecked:

- [AdSense eligibility requirements](https://support.google.com/adsense/answer/9724?hl=en)
- [Preparing site pages for AdSense](https://support.google.com/adsense/answer/7299563?hl=en)
- [AdSense privacy-policy disclosures](https://support.google.com/adsense/answer/1348695?hl=en)
- [Google CMP / EU user consent guidance](https://support.google.com/adsense/answer/7670013?hl=en)
- [AdSense Program policies](https://support.google.com/adsense/answer/48182?hl=en)
- [Google Ads destination requirements](https://support.google.com/adspolicy/answer/6368661?hl=en)
- [Google Ads destination experience](https://support.google.com/adspolicy/answer/16427615?hl=en)
- [Google Ads insufficient original content](https://support.google.com/adspolicy/answer/16427718?hl=en)

None of this research changes deployment or advertising state: the site remains private/noindex in Preview, ad code stays disabled, and no campaign or account action was taken.

## Editorial source-provider and rights gate (research checked 2026-12-08)

**Operational decision:** keep all providers disabled and do not persist real queries or records until separate editorial/legal review and explicit owner authorization. Provider adapters are discovery-only interfaces, not a content license or publication pipeline. The current GDELT adapter requests ArticleList JSON, emits only source URL/title/domain/language/observation time, rejects records carrying text-like fields, and does not write to the database. Keep this metadata limited to private candidate review; a publisher's title/link is not permission to republish its article, excerpts, images or other protected expression.

### GDELT Project

The official GDELT Project states its released datasets may be used for academic, commercial or governmental purposes without fee, and that redistribution/use must cite and link to GDELT. That permission applies to GDELT datasets; it does **not** convey copyright or reuse rights in third-party news stories that GDELT monitors, nor does it authorize republishing those publishers' text or images. Treat DOC/API discovery records separately from the underlying publisher content. If GDELT is ever enabled, cite/link GDELT in the internal source documentation and, if GDELT data is exposed in a product, in a clear product-level attribution appropriate to that use. Verify the live GDELT terms and API behavior before activation.

### Alternatives reviewed; none enabled

- NewsAPI.org's currently published terms say its no-charge Developer plan is for development/testing only, not staging/production; terms prohibit using the service to reproduce or republish copyrighted material and make third-party content subject to the rights of its owners. Do not use the free Developer plan for a live commercial publication pipeline; any later paid plan still would not itself grant publisher copyright rights absent an applicable license.
- AP's public site terms reserve rights in its content and prohibit automated crawling/scraping of its site; AP Media API describes access to licensed multimedia content and contract-based pricing. Do not crawl AP pages or use the API without an owner-approved AP license/contract and confirmed permitted rights.
- RSS is a delivery format, not a blanket content license. Before relying on any feed for automated monitoring, assess its publisher-specific terms, robots/access rules and rights; do not assume RSS allows commercial republication. Prefer a publisher's explicit API/feed license or a dataset with a documented license that covers the intended use. Record provider, license/version, permitted fields, retention, attribution, geography and commercial-use status before integration.

### Editorial and copyright guardrails

Argentina's Law 11.723 protects written expression while distinguishing ideas/procedures from their expression. Article 10 describes comments, criticism or notes for didactic/scientific purposes with a stated limit and only indispensable portions; this is not a blanket guarantee for a commercial news product. Keep the site's own analysis original, evidence-based, attributed and legally reviewed; avoid article-body ingestion, reproduction or close paraphrase, and use only the minimum quotation independently reviewed as legally appropriate. This checklist is operational research, not legal advice; obtain Argentine copyright counsel's review before enabling a source feed or relying on a quotation exception.

### Source readiness checklist before any future activation

- [ ] Owner separately authorizes a specific provider and purpose; no paid plan, terms acceptance, production rollout, or real-query persistence without required approval.
- [ ] Review the provider's current terms, API/feed license and underlying publisher rights; distinguish rights in provider-generated datasets from rights in monitored articles, images and quotations.
- [ ] Limit fields at source and in persistence to what is necessary for private discovery; reject article bodies, extracts, descriptions, summaries and images; document deletion/retention and access controls.
- [ ] Keep query execution off in Preview by default; tests use synthetic fixtures only. Verify no real query or result is logged, persisted, published, exposed to public APIs, or sent to third parties unexpectedly.
- [ ] Keep all candidate URLs for internal human research only. No auto-fetching article bodies, republication, near-copy paraphrase, or public citation block until editorial/legal workflow explicitly authorizes the particular use.
- [ ] For GDELT-derived data, include GDELT Project citation/link where required and explicitly note that GDELT's dataset terms do not license publishers' underlying works.

### Provider / legal sources consulted

- [GDELT Project: About and terms of use](https://gdeltproject.org/about.html)
- [GDELT Project: data and DOC API overview](https://gdeltproject.org/data.html)
- [NewsAPI.org Terms of Service](https://newsapi.org/terms)
- [AP Terms and Conditions](https://www.ap.org/terms-and-conditions/)
- [AP Media API: getting started / licensed content](https://api.ap.org/media/v/docs/Getting_Started_API.htm)
- [Argentina Law 11.723, WIPO Lex text](https://www.wipo.int/wipolex/en/legislation/details/21169)

These sources document provider and legal boundaries only. They do not approve a provider, license publisher content, or change the site's disabled ingestion/publication state.
