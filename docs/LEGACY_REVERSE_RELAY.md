# Mindbody → Netlify → Zapier → Coach Engine

Independent relay for Inferno Hot Pilates. **Live forwarding is disabled by default.**
Open this repository's root as its own VS Code project. It is a standalone
application stored alongside the TNT application, outside TNT's repository:

```text
ChatGPT/
  inferno-tnt-app/
  mindbody-coachengine-relay/
```

Each application owns its Git history, dependencies, environment and deployment.

## Architecture and files

The receiver verifies Mindbody's raw-body HMAC-SHA256 signature, accepts only
`client.created` for `MINDBODY_SITE_ID`, and inserts an approved contact payload into
a durable PostgreSQL outbox. It returns **202 only after persistence**. An atomic
unique key derived from Site ID and `messageId` deduplicates repeated deliveries
across instances and deploys. A changed approved payload under the same ID returns
409 instead of overwriting it.

| Path                                      | Purpose                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `netlify/functions/mindbody-webhook.mjs`  | Public GET/HEAD health checks and POST receiver                    |
| `src/relay.mjs`                           | Authentication, validation, approved fields and durable acceptance |
| `src/outbox.mjs`                          | Parameterized SQL, unique insertion, atomic worker claims          |
| `src/dispatcher.mjs`                      | Bounded delivery and retry policy                                  |
| `src/runtime.mjs`                         | Environment access and lazy, bounded PostgreSQL pool               |
| `netlify/functions/dispatch-mindbody.mjs` | Production schedule, every minute UTC                              |
| `netlify/functions/maintain-mindbody.mjs` | Daily cleanup at 10:00 UTC, including while paused                 |
| `netlify/database/migrations/`            | Automatically applied hosted schema migration                      |
| `tests/`                                  | Synthetic receiver, SQL and delivery failure tests                 |
| `scripts/synthetic-server.mjs`            | Loopback-only Insomnia harness with a mocked destination           |
| `insomnia/TESTING.md`                     | Exact safe request instructions                                    |
| `docs/DEPLOYMENT.md`                      | Netlify configuration, operations and recovery                     |
| `docs/INSPECTION.md`                      | Source discovery, conflicts and project boundaries                 |

No Mindbody REST API key is needed to receive signed webhooks. The signing key is
Mindbody's subscription `messageSignatureKey`, used as the exact UTF-8 string;
it is not Base64-decoded. The header is `sha256=` followed by the Base64 HMAC of the
exact request bytes. Verification uses a constant-time comparison.

## Local commands

Use **Node 24 and npm 11+**; `.nvmrc` and `engines` declare this requirement.
The machine's default runtime may differ; select Node 24 for this project's terminal.
From this relay directory, with Node 24 selected in your terminal:

```powershell
npm ci --ignore-scripts
npm run check
npm run security:check
Copy-Item .env.example .env
npm run dev
```

`npm run dev` uses Netlify Dev **offline** on port 8888. In a second terminal,
`npm run db:migrate:local` applies migrations to its local database only. Netlify
Dev forwarding stays disabled even if a local variable is accidentally true.

For a full signed enqueue / deduplication / mocked-delivery test in Insomnia,
run `npm run dev:synthetic` on port 8889. This harness does not read `.env`, link a
Netlify account or make external deliveries. It stores its synthetic outbox in
ignored `.local/synthetic-db`, so deduplication survives restarts. Use example.com
contacts and the documented fake key only.

If using this computer's bundled Node 24 without changing its system default:

```powershell
$relayNode = 'C:\Users\jaqwa\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$relayNpm = 'C:\nvm4w\nodejs\node_modules\npm\bin\npm-cli.js'
$env:Path = (Split-Path $relayNode) + ';' + $env:Path
& $relayNode $relayNpm ci --ignore-scripts
& $relayNode $relayNpm run check
& $relayNode scripts/synthetic-server.mjs
```

## Environment variables

Set secrets in Netlify's environment settings with **Functions** scope. Redeploy
after changes. Keep credentials out of `netlify.toml`, browser variables and Git.

| Variable                         | Value                                                                    |
| -------------------------------- | ------------------------------------------------------------------------ |
| `MINDBODY_SITE_ID`               | Exact numeric studio ID; negative sandbox IDs are supported              |
| `MINDBODY_WEBHOOK_SIGNATURE_KEY` | Subscription `messageSignatureKey`; never the API key                    |
| `ZAPIER_CATCH_HOOK_URL`          | Existing HTTPS `hooks.zapier.com/hooks/catch/.../.../` URL               |
| `WEBHOOK_FORWARDING_ENABLED`     | Keep `false`; only the exact string `true` enables production forwarding |

Netlify Database supplies `NETLIFY_DB_URL` automatically. It is a privileged secret,
not an additional value to copy into source or a browser bundle. `@netlify/database`
resolves the correct local / preview / production connection. This deployment
requires a Netlify Credit-based plan with Database support; database and scheduled
compute consume credits. No database was provisioned as part of local implementation.

The old `FORWARD_TO_ZAPIER` flag has been removed and cannot enable forwarding.
Preview and development Netlify contexts forcibly disable forwarding in code.
An accidentally true preview variable cannot send to Zapier.

## Contact mapping and delivery

The payload preserves the generated relay's existing Zap field structure:
`messageId`, `eventId`, `eventSchemaVersion`, `source`, and
`eventData.{siteId,clientId,firstName,lastName,email,mobilePhone}`.
Only those fields are stored and forwarded. No birthday, address, health data,
credentials, consent assumptions or extra Mindbody fields are forwarded.
Clients without both an email and mobile phone are ignored; clients with either
channel can be accepted. Email and phone shape validation rejects malformed input.

Workers atomically claim at most three events per minute (about 180/hour without
failures). They POST with a four-second timeout and never follow redirects.
Explicit non-2xx responses retry with backoff of 1, 2, 4, 8, then at most 15 minutes,
up to eight total attempts. Configuration changes affect queued deliveries too;
review a destination or Site ID change before enabling the worker.

Timeouts, network errors and abandoned sends enter `needs_review` because Zapier
may already have accepted the request. A send whose completion cannot be persisted
also remains blocked for review. This deliberately trades automatic recovery for
preventing blind duplicate POSTs. See the recovery runbook before replaying.

An `Idempotency-Key` header is included for correlation, and `messageId` remains in
the payload. **Zapier Catch Hook does not provide a documented exactly-once
contract for that header.** A 2xx acceptance does not prove that LeadConnector
completed its action. Review the existing Add/Update Contact mapping and stable
Mindbody identity before launch. This code cannot guarantee exactly-once CRM
side effects after a downstream partial failure or an operator replay.

Delivered contact payloads are removed immediately. Undelivered / review payloads
are removed after seven days at the next maintenance run (daily even while paused).
Database backups and Netlify retention are separate platform policies. Opaque event
keys, payload digests and status metadata remain for deduplication. No HTTP API
exposes the outbox. Logs contain fixed outcome codes and numeric HTTP statuses only.

## Receiver responses

Netlify may pass HEAD verification through its GET handling path. Both methods
return an empty 200 health response without authentication, storage or forwarding.
Only POST can process events and always requires a valid signature.

| Response        | Meaning                                                          |
| --------------- | ---------------------------------------------------------------- |
| HEAD/GET 200    | URL verification; does not prove database or downstream health   |
| POST 202        | Durably queued, or an identical already-known event              |
| POST 204        | Other event / site, or no usable contact channel                 |
| 400 / 413 / 422 | Invalid JSON or UTF-8 / too large / invalid schema or fields     |
| 401             | Missing or invalid signature                                     |
| 405             | Unsupported method; Allow is GET, HEAD, POST                     |
| 409             | Same message ID reused with different approved data              |
| 503             | Disabled forwarding, missing configuration or failed persistence |

Disabled signed events return 503 without being stored or acknowledged as delivered.
Mindbody retries non-2xx deliveries every 15 minutes for up to three hours, so this
switch is not a backlog mechanism. Keep the subscription inactive during setup.
A 202 transfers retry responsibility to the persisted outbox.

## Verification and deployment

`npm run check` checks formatting, source syntax, safe deployment defaults, and the
synthetic tests against a real PostgreSQL-compatible PGlite engine. Tests substitute
all HTTP delivery; they do not load `.env` or send any real contact information.
Tests exercise concurrent calls, but PGlite is single-process; this is not a
multi-instance production load test. `npm run security:check` scans source secret
patterns and checks dependency advisories. The scanner is a focused guard rather
than a complete secret-detection service.

Netlify function source is outside the static publish directory. Static headers in
`netlify.toml` apply only to CDN responses; the receiver sets its own security and
no-store response headers. There is no SPA rewrite and no frontend JavaScript.

Use [the deployment guide](../docs/DEPLOYMENT.md) for preview preparation. Production
deployment, hosted environment changes, live subscriptions, publishing the Zap and
enabling forwarding require explicit later approval. Nothing here performs them.

## Official documentation

- [Mindbody Webhooks API, signing and retry contract](https://developers.mindbodyonline.com/WebhooksDocumentation)
- [Netlify Functions](https://docs.netlify.com/build/functions/get-started/)
- [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/)
- [Netlify environment variables for functions](https://docs.netlify.com/build/functions/environment-variables/)
- [PostgreSQL row locking](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
