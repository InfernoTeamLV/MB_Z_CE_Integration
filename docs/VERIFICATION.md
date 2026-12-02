# Verification record

Local verification on November 30, 2026, using Node 24.22.1 and npm 11.20.0.

## Relay checks

- Original generated source: 14 / 14 tests passed before integration.
- Final receiver / dispatcher / SQL / runtime suite: 37 / 37 tests passed.
- Formatting, source syntax, Node runtime and disabled-default checks passed.
- Source secret-pattern scan passed; .env and local runtime state are Git-ignored.
- Clean npm install verified. Initial Netlify CLI dependency audit exposed
  GHSA-g3hv-75wg-m249 in minimatch; a targeted override to 11.0.5 resolved it.
  The final full npm audit reported zero vulnerabilities. No forced downgrade or
  automatic audit fix was used.
- Netlify CLI bundled all three functions; manifest identified modern runtime
  API v2, Node 24, the one-minute dispatcher and daily maintenance schedules.
  The installed Netlify packager selects NFT for modern v2 functions; the
  inherited legacy esbuild override was removed to use that supported default.
  Archive inspection found no .env, .git or local state files in the bundles.
- Original loopback HTTP requests before the HEAD compatibility update: HEAD 200, GET 405,
  unsigned POST 401, valid signed client.created POST 202, repeated POST 202,
  correctly signed wrong-site event 204. Exactly one mock sink delivery occurred.
- A fresh process reopened the on-disk synthetic outbox and confirmed one
  delivered row, one send attempt, and a cleared contact payload.
- Synthetic delivery covers database commit acknowledgements lost to the caller,
  concurrency, persistent duplication, altered messages, invalid input, storage
  failures, non-2xx / rate-limit / redirect responses, bounded backoff, timeout /
  network uncertainty, abandoned sends, completion-write failures and retention.

## Separate TNT checks (historical)

The existing npm run check workflow was run. Its original lint discovery crossed
into a Black Friday backup repository; narrow project-boundary and cache exclusions
corrected that tooling conflict without changing application logic or dependencies.
Formatting, ESLint and TypeScript checks then passed. The first full UI suite
reported 152 passing tests and four timing failures across ProfileSelection,
ConnectedBiometrics and MemberDashboard. All 19 tests in those three files passed
when rerun with one worker, consistent with local timing contention. No application
test expectations or timeouts were changed. The final full rerun passed all 156
tests in 36 files with the normal two-worker configuration. Public assets, the
production build, all 24 generated-worker offline checks, performance budgets,
production artifacts and the parent source secret scan also passed. The first
resource-contended run is retained here as a test-timing limitation.

Those TNT results used temporary project-discovery exclusions during the initial
implementation. The exclusions were removed when the relay was moved into a
standalone sibling folder, restoring TNT to its pre-task local state. The relay's
build, tests, database and deployment have no dependency on the TNT project.

## Deployment limits

No hosted deployment or database provisioning was performed. Production security
headers, actual Mindbody delivery, Zapier task execution and Coach Engine mapping
still need separately approved deployed verification. PGlite tests serialize SQL
execution within one process; they do not replace multi-instance PostgreSQL load
testing. Throughput is deliberately bounded at three deliveries per minute.

Tests used synthetic contacts and mocked HTTP delivery only. No live subscription,
Zap or forwarding configuration was enabled.

## Standalone application relocation

The complete relay checkout now lives at
`C:\Users\jaqwa\Documents\ChatGPT\mindbody-coachengine-relay`, alongside TNT.
Git HEAD, Git configuration, the private local environment file and the lockfile
were checked for integrity across the move. Dependencies and local runtime state
were preserved. All 37 relay tests and the source/default checks passed from the
new application directory; the dependency audit reported zero vulnerabilities.
TNT's Git diff was restored to its original local changes, without relay exclusions.

## Hosted HEAD compatibility

The initial draft deployment returned 405 to an independent HEAD request. Its
Netlify request record identified the request as GET. The receiver now treats
both GET and HEAD as empty, side-effect-free health checks returning 200. Event
processing remains restricted to authenticated POST requests. Unsupported methods
return 405 with Allow: GET, HEAD, POST. The regression tests exercise both health
methods without credentials or database access, including the Netlify adapter.
A new draft deployment is required; an existing immutable deploy URL retains the
old behavior. Live forwarding remains disabled.

## December 1, 2026 security recheck

The initial verification above predates hosted setup; see [project status](../PROJECT_STATUS.md)
for the current deployment and walkthrough checkpoints.

A fresh audit reported new development-tool advisories. Scoped npm overrides now
use minimatch 11.0.10, glob 14.0.7 and tar 8.0.5 on Node 24. The runtime dependencies
and Netlify CLI version are unchanged. All 37 relay tests pass and the full audit
reports zero vulnerabilities. No forced audit fix was used.

The affected ranges and fixed releases are documented in the upstream advisories:
[minimatch](https://github.com/advisories/GHSA-cf2h-pxjq-68xw),
[glob](https://github.com/advisories/GHSA-qxr8-q827-836c) and
[tar](https://github.com/advisories/GHSA-25mm-r35j-6hgm).

Direct Netlify packaging verified all three functions as Node 24, runtime API v2,
with the expected dispatcher and maintenance schedules. The local CLI packaging
command stalled before completing; GitHub CI will exercise the CLI command again.
Remove these overrides once upstream dependencies select fixed versions and the
Node 24 checks, packaging and audit pass without them.

## December 1, 2026 hosted and CRM checkpoints

The feature Deploy Preview applied the outbox migration and exposes all three
Node 24 functions with the expected schedules. The user confirmed that
`public.relay_events` exists. Synthetic preview checks returned HEAD 200, unsigned
POST 401 and signed POST 503 with `Forwarding disabled`.

The user reported a successful, manually initiated Zapier action test on the
synthetic email-matched contact: one Customer remained, both `mindbody` and
`mindbody lead` tags were present, and outbound DND stayed enabled. This verifies
that observed update case, not the complete scheduled Mindbody-to-CRM pipeline.
New-contact creation and missing-email cases remain pending.

Mindbody Site ID 21712 was supplied by the user. The user reported GET subscriptions
returned 200 with no subscriptions; the subscription POST is prepared but unsent.
