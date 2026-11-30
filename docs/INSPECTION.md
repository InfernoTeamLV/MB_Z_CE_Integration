# Workspace inspection and integration decision

Inspected on November 30, 2026. No credentials or existing environment contents
were copied into the integration.

- The originally inspected workspace was the TNT training application: React 19, TypeScript 6,
  Vite 8, React Router, Supabase-backed features, Vitest and a PWA. It targets
  Node 24 / npm 11 and uses package-lock.json. Its Netlify build produces `dist`,
  has a SPA catch-all rewrite and security headers, and has no Netlify Functions.
- TNT's origin is InfernoTeamLV/TNT-APP, on codex/owner-role-access. Existing
  uncommitted .gitignore / .prettierignore changes, AGENTS.md and Black Friday
  planning documentation were present and preserved.
- landing-page, black-friday and cyber-monday are independent repositories with
  their own configuration, dependencies and deployment boundaries. They were
  inventoried but not edited or copied.
- Generated source was found at
  `C:\Users\jaqwa\Downloads\mindbody-coachengine-relay\mindbody-coachengine-relay`.
  Its 14 original tests passed on Node 24 before changes. Its modern .mjs function
  style was retained; source services are independent of browser code.
- That source had raw-body signing, Site ID filtering and an approved-field
  payload, but no persistent idempotency or durable retry queue. It used
  FORWARD_TO_ZAPIER instead of the requested WEBHOOK_FORWARDING_ENABLED. The
  starter supported Node 22+, while TNT requires Node 24. Its .netlify runtime
  state and node_modules were intentionally excluded from the import.
- GitHub inspection found InfernoTeamLV/MB_Z_CE_Integration public, writable and
  empty. Copying TNT history there would expose unrelated application source and
  produce the wrong deployment. Changing the parent origin would break TNT's
  workflow. The relay lives in a standalone sibling application folder,
  `ChatGPT/mindbody-coachengine-relay`, with the requested remote and branch.
  Open that folder separately in VS Code; it is outside `ChatGPT/inferno-tnt-app`.
- Replacing root package.json or netlify.toml would break the TNT build / routing.
  The relay owns its own package, lockfile, .env.example and Netlify configuration.
  No TNT configuration changes are needed for the standalone application.
  Temporary TNT tool-discovery exclusions added during the first implementation
  were removed when the relay was moved out. TNT's existing local changes were
  preserved. Its pre-existing campaign-discovery tooling issue remains a TNT
  concern and does not affect the relay's independent checks.
- Persistent idempotency and atomic queue claims require transactional storage.
  Netlify Database is used instead of an in-memory Set, filesystem state or a
  blob read-then-write lock. Hosted database provisioning and cost approval remain
  deployment steps; local tests use an isolated PostgreSQL-compatible engine.

Official references checked: Mindbody WebhooksDocumentation (HEAD/POST, UTF-8
HMAC-SHA256 + Base64, unique messageId, unordered duplicates, 10-second receipt
window and three-hour retry horizon), Netlify Functions / Database documentation,
and current npm engine metadata for the pinned runtime dependencies.
