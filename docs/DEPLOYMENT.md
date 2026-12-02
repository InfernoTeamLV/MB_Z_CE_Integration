# Netlify preparation and operations

## Ownership and approval boundary

Repository: InfernoTeamLV/MB_Z_CE_Integration. Use a dedicated Netlify project;
do not link the TNT, Planksgiving, Black Friday or Cyber Monday sites. Inferno's
repository / Netlify owner approves production deploys and configuration changes;
the integration operator monitors Mindbody deliveries, the outbox, Zap task history
and Coach Engine outcomes. Assign those people before launch.

Current walkthrough results and deployment identifiers are recorded in
[project status](../PROJECT_STATUS.md). The initial main baseline is published with
forwarding disabled; the feature relay has passed preview verification and awaits
production-release approval. Keep forwarding false throughout release setup.
Importing / deploying a Database-enabled project can provision a billable database;
obtain hosting approval before creating additional infrastructure.

The formerly empty GitHub repository is bootstrapped with the imported generated
starter as the main-branch review base (its commit skips CI / Netlify builds).
The completed integration is on feat/mindbody-coachengine-netlify-webhook for a
draft PR. Review the feature branch in previews; main is not the completed relay
until a separately reviewed merge. No merge is performed by this task.

## Deployment settings

1. After approval, import **MB_Z_CE_Integration** into its own Netlify project.
   Repository root is the base directory; open the standalone relay folder as its
   own project. TNT has its own separate checkout.
2. Confirm Node 24, `npm run build`, publish `public`, functions
   `netlify/functions`, and the committed npm lockfile. Netlify installs dev
   dependencies for build tooling via NPM_FLAGS. Build does not need real secrets.
3. Ensure the team has a Credit-based plan with Netlify Database support and
   approves the database / scheduled-compute cost. The installed
   `@netlify/database` package and migration enable provisioning and migrations.
   Hosted DDL is applied by the deploy; never manually run it against production.
4. Set the four variables from README in the **Functions** scope, using synthetic
   values for preview testing. Mark the signing key and Catch Hook URL secret.
   Keep `WEBHOOK_FORWARDING_ENABLED=false`. Do not use VITE_ or other public prefixes.
5. Begin with a Deploy Preview after review approval. Do not run `netlify deploy
--prod` during preparation. If using a separately approved CLI draft deploy,
   link only the new project (`npx netlify link`) and use `npx netlify deploy --build`
   without `--prod`. Linking writes ignored `.netlify/state.json`; never commit it.
6. Confirm all three functions are discovered: `mindbody-webhook`,
   `dispatch-mindbody`, `maintain-mindbody`. The two scheduled functions have no
   public HTTP endpoint. Schedules execute only on published production deploys.
   Preview databases are isolated branches, but may contain copied production data
   once production is populated; do not share preview links or expose data APIs.
7. Public receiver path is exactly `/.netlify/functions/mindbody-webhook`. There
   is no rewrite or catch-all SPA fallback. Verify HTTPS HEAD 200, GET 200, unsigned
   POST 401 with configured synthetic key, and signed relevant POST 503 while off.
8. Inspect actual function response headers (no-store, nosniff, restrictive CSP,
   no framing), static headers and platform HTTPS. Static `[[headers]]` rules do
   not apply to function responses. Mindbody must be able to reach the receiver
   without browser login; signature validation is the receiver's authentication.

Changing hosted variables requires redeployment. Forwarding is additionally
disabled in code for every Netlify context other than production. No instruction
here authorizes enabling it, activating a subscription or publishing the Zap.

## Local Netlify verification

With Node 24 selected in this relay directory:

```powershell
npm ci --ignore-scripts
npm run check
npm run security:check
Copy-Item .env.example .env
npm run dev
```

Only copy the example if .env does not exist. In a second terminal, while offline
Netlify Dev is running: `npm run db:migrate:local`. This applies local migrations
only. Test `http://localhost:8888/.netlify/functions/mindbody-webhook` in Insomnia.
The loopback synthetic harness uses port 8889 and requires no Netlify account.

For function bundling without a deploy, use `npx netlify functions:build --src
netlify/functions --functions .netlify/functions-build`. This does not apply hosted
migrations or enable automation. CI also verifies this packaging step.

## Delivery review and recovery

Monitor fixed outcome codes in Netlify, failed scheduled invocations, Mindbody's
subscription delivery counters and Zap task history. HEAD is URL validation only.
The outbox's `pending`, `sending`, `needs_review` and `expired` counts require
operational monitoring before launch; this repository does not configure alerts.
Inspect metadata through authenticated Database administration with least-privilege
read access. Do not paste payloads, secrets or raw driver errors into tickets.

- `pending`: a future scheduled run will retry when due. Eight explicit non-2xx
  rejections stop automatic retries. Resolve the downstream problem first.
- `sending`: a worker owns it. After two minutes, maintenance moves abandoned
  sends to `needs_review`; it never automatically posts them again.
- `needs_review`: reconcile the exact `messageId` with Zapier history and Coach
  Engine before replay. Absence of an HTTP response does not mean no delivery.
  If accepted, record a reviewed delivery and purge the payload. If confirmed
  unaccepted, a narrowly scoped, approved DML migration may return the row to
  pending with attempts reset. Never clear the outbox or change all statuses.
- `expired`: contact data is gone after the seven-day retention window. Recovery
  needs a separately approved controlled reconciliation / backfill from Mindbody;
  retries of that old message remain deduplicated.

Operator-reviewed production state changes must be expressed as new DML migrations
through the normal review / deployment process. There is no unauthenticated replay
endpoint and no automatically destructive recovery command. Never edit or remove
an applied migration. No historical client backfill or daily sync is implemented.

Accepted Zapier tasks can still fail later in LeadConnector. Check the existing
Add/Update Contact mapping and stable Mindbody client identity; the relay does not
assert purchase completion, marketing consent or successful CRM automation.

## Pause and fix forward

If a published release misbehaves, the owner can set forwarding false and redeploy
after approval; scheduled cleanup still runs. Incoming matching events then return
503 and Mindbody retries only for three hours. Use a reviewed revert / fix commit
and a new deploy to restore the last known behavior. Preserve the outbox and its
deduplication keys. Do not force-push, delete hosted data, or restore old schema
snapshots as a routine code rollback.

The TNT app has a separate application folder, origin and deployment. Its configuration and
history must never be pushed to the integration repository or used for this site.
