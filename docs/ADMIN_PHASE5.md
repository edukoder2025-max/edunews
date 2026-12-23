# Admin review workflow — implementation and Preview gate

**Current code state (verified on `v2`):** the admin shell is served only after Supabase Auth validates the presented access token with `auth.getUser()` and the returned email exactly matches `ADMIN_EMAIL`. A caller-supplied `x-admin-email` is not trusted. Middleware and each admin API enforce the same identity gate. The admin APIs read editorial queue items/review history from the isolated Supabase project and record approve/reject through the `decide_editorial_item` RPC, which locks a pending row, updates its state and appends a review record atomically. There is no publication adapter; responses explicitly report publication disabled. RSS/source ingestion and push are disabled.

## Preview-only status and important limitations

- Repository: private `edukoder2025-max/elironico-nuevo`, branch `v2` only.
- Supabase target: isolated project `nwbqbfnawsssagtqlgot` (us-west-2). Migration `0001_init.sql` is applied and its 12 tables have RLS enabled. The exact admin email stored in `public.config` was verified as `sarmientoisrael118@gmail.com`.
- Migration `0002_editorial_review_rpc.sql` is present in the repository but **has not been verified as applied**. The review API depends on that RPC; do not claim durable decisions work against the live project until migration status is checked and a safe Preview end-to-end test confirms it.
- The admin auth/data code is implemented, but Vercel team authorization currently prevents inspection/deployment of a fresh protected Preview. No authenticated admin session or end-to-end login/review has been verified. The administrator invitation is still pending.
- Do not use a local fixture, CI contract, or code path as evidence of a working deployed admin. Do not deploy to production or make the site public.

## Safe verification gates

1. Confirm exact Vercel project/team, branch and Preview target; use only encrypted Preview environment variables for the isolated Supabase URL, anon key and service-role key. Never expose service-role credentials to the browser or enable them in Production.
2. The `decide_editorial_item` function is present in the isolated project's Postgres catalog; its ACL grants execution to `service_role` and not `anon`. Before any database change, inspect migration history and confirm project identity. Do not reapply the migration blindly; verify no content-publication behavior is added.
3. Verify Supabase Auth has the exact allowed admin identity and a safe Preview callback/origin. Do not send an invitation or alter auth settings without the owner authorization required for that external account action.
4. On protected Preview, test unauthenticated requests (401, no writes), a non-admin authenticated identity (denied), and the exact admin login. Use an explicitly synthetic, disposable pending record; verify queue read, approve/reject persistence, audit attribution, duplicate decision conflict and reload durability. Remove the test record only through a reviewed, authorized cleanup; never use real editorial content as a test fixture.
5. Confirm public routes remain noindex/blocked in Preview, private admin routes/data cannot be fetched anonymously, and ingestion, publishing, ads, push and collection endpoints remain disabled. Run responsive, accessibility, security and production-build checks before declaring the panel ready.

CI validates code and contracts, not Supabase/Vercel runtime configuration. A successful CI run is not evidence that Preview login, migration 0002, durable decisions or publication are live. Production release, publication, source activation and Ads/AdSense remain separate owner-approval gates.
