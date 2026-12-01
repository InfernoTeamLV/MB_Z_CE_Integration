# Project status

- Implemented: GET/HEAD health checks and signed POST receiver, Site ID filter, minimal contact mapping,
  durable outbox, persistent idempotency, bounded retries, uncertain-delivery hold,
  retention, nonproduction forwarding guard, synthetic tests and local harness.
- Prepared: independent repository, Node 24 lockfile, Netlify configuration,
  database migration, CI checks and deployment / Insomnia runbooks.
- Not performed: hosted deploy, hosted database provisioning, real environment
  configuration, live Mindbody subscriptions, Zap publication or real forwarding.
- Required before launch: approve hosting and database cost; validate deployed
  endpoint/security headers and production database concurrency; confirm actual
  Zapier / LeadConnector mappings and recovery ownership using approved test scope.
