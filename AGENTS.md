# Relay engineering guidance

- This is the independent Mindbody / Zapier integration repository. Its only Git
  remote is InfernoTeamLV/MB_Z_CE_Integration. Keep its application folder outside
  the TNT repository. Do not copy other projects' source, configuration or
  credentials into this repository.
- Use Node 24 and npm ci with package-lock.json. Keep dependencies small. Verify
  official vendor documentation before changing signatures or integrations.
- Keep authorization and validation on the backend. Accept empty GET/HEAD health
  checks and signed POST event requests. Never log payloads, contacts, webhook URLs, secrets or raw errors.
- Keep WEBHOOK_FORWARDING_ENABLED=false by default and disable forwarding in
  nonproduction Netlify contexts. Never create/activate Mindbody subscriptions,
  publish a Zap, enable live forwarding or deploy to production without approval.
- Use synthetic data and mocked delivery for tests. Never send tests to the real
  Catch Hook. Use npm run check and npm run security:check before committing.
- Preserve durable idempotency across deployments. Queue before acknowledging.
  Do not blindly replay uncertain deliveries. Database migrations ship through
  Netlify deploys; never apply DDL directly to a hosted database.
- Preserve minimal contact fields and bounded retries. Purge queued contact data
  after seven days and immediately after successful delivery. Explain operational
  limits, database cost, throughput and recovery steps in the deployment guide.
- Treat performance, scalability, accessibility and security as acceptance
  criteria. Keep the static service page readable on small screens, keyboard
  accessible, high contrast and free of unnecessary JavaScript or motion.
- Preserve unrelated user changes. Do not force-push or merge directly to main.
