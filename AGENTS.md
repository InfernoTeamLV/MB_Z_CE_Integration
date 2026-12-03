# Integration engineering guidance

- This is the independent Inferno Hot Pilates integration repository,
  InfernoTeamLV/MB_Z_CE_Integration. Keep it outside the TNT application and
  preserve unrelated projects, changes and credentials.
- The primary requested flow is Coach Engine New client intake -> Zapier ->
  Netlify -> Mindbody Site 21712 studio client profile. Preserve the existing
  Inferno Liability waiver workflow and ihp waiver lead tag.
- The earlier Mindbody -> Netlify -> Zapier -> Coach Engine relay is separate.
  Preserve its receiver, functions, tables and tested behavior; keep it disabled.
- Use the supported Node 24 runtime and npm ci with the existing lockfile.
  Keep dependencies small and verify current official vendor documentation.
- Keep authorization, source location/form validation and field validation on
  the server. The intake uses its own bearer secret; the reverse receiver uses
  the official Mindbody signature scheme. GET/HEAD health responses are empty.
- Never log contacts, payloads, credentials, tokens, webhook URLs or raw provider
  errors. Keep privileged credentials out of Git and browser variables.
- Keep MINDBODY_CLIENT_CREATION_ENABLED=false and
  WEBHOOK_FORWARDING_ENABLED=false by default. Force both off outside Production.
  Live client creation, subscription activation, automation publishing and
  production deployments require explicit user approval.
- Test with synthetic data and mocked delivery. Real Catch Hook tests need an
  explicit scoped user exception. A vendor validation tool must always send
  AddClient Test:true; real creation is a separate approval.
- Names, email, birth date, phone and required address fields form the intake
  contract. The user approved mapping one phone to HomePhone and MobilePhone.
  Preserve calendar dates, reject unknown fields, and keep signature/health
  content outside this profile-only contract.
- Do not infer liability release, login creation, memberships, purchases or
  marketing consent from a form submission.
- Search for existing profiles with authorized staff access before creating.
  Preserve durable SQL idempotency and email reservations. Never blindly retry
  an uncertain external creation or overwrite an existing profile.
- Queue before returning 202. Keep bounded retries for safe reads, review states
  for ambiguous writes, payload cleanup after success, and bounded retention.
- Hosted schema/data changes ship as reviewed migrations through Netlify.
  Never manually apply hosted DDL, reset a production database or delete
  deduplication records to force a replay.
- Run npm run check and npm run security:check before commits. Test important
  behavior and failure paths; explain throughput, privacy and recovery limits.
- Treat performance, scalability, accessibility and security as acceptance
  criteria. Preserve the small static service page and existing application.
- Preserve unrelated work; never force-push, overwrite commits, merge directly
  into main or perform destructive operations without explicit approval.
