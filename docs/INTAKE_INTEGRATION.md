# Coach Engine intake to Mindbody

## Intended result

A submission of **New client intake** at Inferno Hot Pilates creates or matches
one studio client profile at Mindbody Site **21712**.

The path is:

1. Coach Engine: Form Submitted, filtered to New client intake.
2. A native Add to Workflow handoff enrolls a small helper that sends only approved contact fields to the new Zapier Catch Hook.
3. Zapier sends structured JSON to the authenticated **coachengine-intake** function.
4. Netlify persists an intake job before returning HTTP 202.
5. The scheduled worker checks existing Mindbody profiles, then creates one if appropriate.

Reuse **Inferno Liability waiver**, preserving the initial **ihp waiver lead**
tag, user assignment, New Studio Client notification, one-minute wait, welcome
SMS, 90-minute wait and experience/review SMS. The user also requested the existing
**first class done** tag immediately on waiver submission; add it alongside the
initial tag. This rule does not verify attendance.

Prepare one native Add to Workflow handoff after the notification and before the
first wait, plus a small draft helper containing the outbound Custom Webhook.
The helper has no separate form trigger; enrollment comes from the existing
workflow. This keeps external delivery retries out of the welcome/review sequence.
Verify enrollment and failure behavior before approved publication. Do not change
the live waiver workflow while preparing the helper.

Keep the new intake Zap separate from the tested reverse Zap. Send only curated
contact fields: signature images, health limitations, fitness goals, waiver text,
marketing checkboxes and Coach Engine tags are outside the intake contract.

This integration creates a studio profile. It does not set a consumer username,
password, liability release, membership, purchase or marketing subscription.
Existing Mindbody records are matched without overwriting their fields.

## Implementation state

The implementation is on **codex/coachengine-mindbody-intake** in
[draft PR #2](https://github.com/InfernoTeamLV/MB_Z_CE_Integration/pull/2).
The Git-backed preview deployed all six functions and applied the intake migration;
the user verified both tables. It has not been merged or deployed to production.
Step 5 passed: preview HEAD 200, unsigned POST 401 and authorized synthetic
POST 503 Mindbody client creation disabled. A secret-format configuration issue
was corrected using a validated private local file. Step 6 prepares integration
with the existing waiver workflow, a draft webhook helper and the new draft Zap.
No studio API calls have been made by these tests.
The reverse flow remains preserved and disabled.

## Functions and storage

| Component          | Purpose                                                             |
| ------------------ | ------------------------------------------------------------------- |
| coachengine-intake | Empty GET/HEAD health checks; authenticated JSON POST receiver      |
| dispatch-intake    | One job per minute on published production deploys                  |
| maintain-intake    | Daily retention and abandoned-lease maintenance                     |
| public.intake_jobs | Durable intake deduplication, delivery state and profile references |

The intake migration is **20261202000100_create_intake_jobs.sql**. It ships through
Netlify's Git-backed deployment migration process. Do not apply hosted DDL manually.
The existing **relay_events** table and reverse functions are unchanged.

Production endpoint after deployment:

    https://mindbody-coachengine-relay.netlify.app/.netlify/functions/coachengine-intake

The scheduled functions have no public invocation URL. The default region,
memory and supported Node 24 runtime are retained. Function response security
headers are set in code; static headers in netlify.toml apply to static files.

## Required configuration

Keep the creation switch false until an explicitly approved test or launch.
The runtime forces it false in every nonproduction deploy context.

| Variable                         | Purpose                                                      |
| -------------------------------- | ------------------------------------------------------------ |
| MINDBODY_SITE_ID                 | 21712 in production; fixture 12345 only in the synthetic lab |
| MINDBODY_CLIENT_CREATION_ENABLED | false by default; exact lowercase true enables production    |
| MINDBODY_API_KEY                 | Mindbody developer API key; secret                           |
| MINDBODY_STAFF_USERNAME          | Approved integration staff username; secret                  |
| MINDBODY_STAFF_PASSWORD          | That staff account's password; secret                        |
| COACHENGINE_INTAKE_SECRET        | Independent 32–256 printable-character bearer secret         |
| COACHENGINE_LOCATION_ID          | Exact Inferno Hot Pilates location ID                        |
| COACHENGINE_INTAKE_FORM_ID       | Exact New client intake form ID                              |

Staff authentication is needed for existing-client search. Use an approved
integration staff account with permission to view the relevant client population
and create clients. Confirm permissions before launch. Tokens are acquired from
the documented usertoken/issue endpoint and refreshed before expiration; they
are cached only in process memory.

Set hosted secrets in Netlify's environment UI, in Production, with the Functions
scope. Do not put them in netlify.toml, browser variables, source files or screenshots.
Environment changes require a new deployment. Keep local .env files ignored.

The old **MINDBODY_WEBHOOK_SIGNATURE_KEY** authenticates incoming Mindbody events,
not this endpoint. The old **ZAPIER_CATCH_HOOK_URL** is a destination for the reverse
relay; the new intake Catch Hook URL belongs in Coach Engine's outbound workflow.

The pending Mindbody event subscription is unnecessary for this one-way flow.
Keep it PendingActivation and keep the old reverse Zap Off and
WEBHOOK_FORWARDING_ENABLED=false.

## Input contract and field mapping

POST JSON, Content-Type application/json, with this header:

    Authorization: Bearer <COACHENGINE_INTAKE_SECRET>

Use the workflow and Zapier field pickers to produce the shape in
[samples/coachengine-intake.json](../samples/coachengine-intake.json).
Do not type guessed custom-field merge keys. Map actual form values and source IDs.

| Intake JSON field             | Mindbody field                                |
| ----------------------------- | --------------------------------------------- |
| contact.firstName             | FirstName                                     |
| contact.lastName              | LastName                                      |
| contact.email                 | Email and existing-profile matching           |
| contact.phone                 | Both HomePhone and MobilePhone, as approved   |
| contact.birthDate             | BirthDate, preserving the calendar date       |
| contact.addressLine1          | AddressLine1                                  |
| contact.city                  | City                                          |
| contact.state                 | State                                         |
| contact.postalCode            | PostalCode                                    |
| contact.country               | Optional Country; two-letter code if supplied |
| contact.emergencyContactName  | Optional EmergencyContactInfoName             |
| contact.emergencyContactPhone | Optional EmergencyContactInfoPhone            |

schemaVersion must be 1. locationId, formId and contact.id are mandatory.
Only the configured location and form are accepted. The caller cannot choose a
Mindbody Site ID. Unknown fields are rejected instead of being stored.

Names, email, phone, birth date and the four required address fields are mandatory.
The primary phone must include its country code, for example +17025550123.
Birth dates accept YYYY-MM-DD or MM/DD/YYYY, with calendar and future-date validation.
Optional emergency phone values must include a country code when mapped.
Omit optional fields when not mapped; never supply invented values.

The participant signature stays in Coach Engine. No liability-release flag is
inferred. All six Mindbody email/text opt-in flags are explicitly false for new
profiles; this project does not transfer marketing consent.

Before creating, the worker reads the business-mode required fields using the
staff token. A new or unsupported requirement, including incomplete emergency
contact groups, sends the job to review rather than fabricating data.

## Existing clients and duplicate handling

An intake key binds Site ID, Coach Engine location and contact ID. A separate
unique email digest reserves each submitted email at the target site.

- Identical repeated submissions return 202 and do not add another job.
- Changed approved data for the same contact returns 409 for review.
- A different Coach Engine contact using a reserved email also returns 409.
- Exact email plus normalized first/last-name matches reuse a single active
  individual profile; a conflicting stored birthday requires review.
- Multiple email matches, different names, masked identity, inactive profiles or
  excessive search results require review.
- A vendor duplicate-creation response triggers a read-only reconciliation,
  never another automatic creation POST.

These conservative rules deliberately avoid merging family/shared-email records
or overwriting a previously linked profile. They need owner review before launch.

## Failure and retention policy

Database claims use atomic row locking and 90-second leases. Before AddClient,
the worker commits a **creating** state. A timeout, network error, malformed success
response or rejected creation requires manual review. Creation POSTs are never
automatically replayed, even on 429/5xx. Check Mindbody before resolving an
uncertain result; never blindly replay the Zap or delete a deduplication row.

Transient reads can retry after 1, 2, 4, 8, then up to 15 minutes, capped at eight
attempts. Authentication/permission failures require review. Abandoned read leases
may retry; abandoned creation leases require review.

The worker handles at most one job per minute, about 60/hour before delays.
Budget one to two minutes for an isolated happy-path delivery; bursts queue.
This is a deliberate initial throughput limit, not an immediate-response SLA.
Review peak intake volume, queue age, errors and credit usage before launch.

Success removes the raw contact payload immediately. Review/undelivered payloads
are purged after seven days at the next maintenance run, which also runs while
creation is disabled. Active leases finish or expire before retention changes.
Digests, state, attempts and linked Mindbody profile IDs remain for deduplication.
These are protected operational references, not a claim of anonymization.
Backups and Zapier's own run history have separate retention policies.

There is no public queue reader or manual requeue API. SQL access is administrative.
Application logs contain fixed outcome codes. A receiver configuration failure
also names the allowlisted invalid environment variables, without their values;
use this admin diagnostic to distinguish missing site/source settings from an
invalid bearer secret. The public 503 response stays generic. Raw requests,
provider responses, credentials and contacts are not logged.

## Zapier conversion

See [the Zapier setup notes](../zapier/README.md) and
[the paste-ready JavaScript action](../zapier/normalize-intake.cjs).
Prepare the new draft order as Catch Hook -> synthetic-email filter -> Code by
Zapier -> authenticated JSON POST to Netlify.

The code accepts mapped fields, converts supported birth-date formats to a
calendar date, validates international phone numbers and returns one payload_json
string. It performs no network calls and takes no credentials. Date/phone errors
report a field name, never the rejected value. The user approved a +1 default
for ten-digit North American numbers in both phone fields; existing international
+country codes remain unchanged. Eleven-digit numbers beginning with 1 receive
the missing + prefix. Other ambiguous/malformed inputs are rejected.

The helper's real merge substitution/escaping must still be tested with controlled
synthetic contacts. A direct synthetic POST from Insomnia only tests Catch Hook
capture. Keep the helper and Zap in Draft and both integration switches false
while preparing this setup.

## Local synthetic lab

Use Node 24 and npm 11+. Existing dependencies and lockfile are retained.

    npm ci --ignore-scripts
    npm run dev:intake:synthetic

The lab binds to 127.0.0.1:8890, uses an in-memory PostgreSQL-compatible engine,
and substitutes every Mindbody HTTP request. It reads no .env files and uses no
real credentials. Restart it for a fresh lab.

In Insomnia:

1. Create a separate **Coach Engine to Mindbody | Intake Tests** collection.
2. HEAD http://127.0.0.1:8890/.netlify/functions/coachengine-intake -> 200, empty body.
3. POST the sample as JSON without Authorization -> 401.
4. POST with Authorization: Bearer local-synthetic-intake-secret-0001 -> 202 Accepted.
5. GET http://127.0.0.1:8890/__intake-test/status -> one created job, payload cleared,
   profileCreations=1 after the two-second mock worker runs.
6. Repeat the identical POST -> 202; profileCreations stays 1.
7. Wrong form/location or missing address -> 422.
8. Same contact with changed data -> 409.

Use Body > Binary file for the sample if convenient. This flow uses bearer
authentication; the old X-Mindbody-Signature header is not used.

Automated checks:

    npm run check
    npm run security:check

Tests block real HTTP and exercise the receiver, SQL queue, worker, API contract,
privacy, concurrency and failure paths. PGlite is single-process, so this is not a
multi-instance production load test.

## Optional vendor validation, with no profile creation

Only after configuring a private ignored .env.intake-test file with API key,
staff username/password and Site ID:

    node --env-file=.env.intake-test scripts/validate-mindbody-intake.mjs

This tool accepts only the committed synthetic fixture and always sends Test:true.
The official SDK states that test mode validates without adding/updating clients.
It does not enqueue jobs or enable either hosted integration. It prints only
validation status and required field names. A real write is a separate approval.

## Response checks

| HTTP status           | Meaning                                                              |
| --------------------- | -------------------------------------------------------------------- |
| GET/HEAD 200          | Health only, no database or Mindbody calls                           |
| POST 202              | Persisted or identical known intake; not proof of completed creation |
| 400 / 413 / 415 / 422 | Bad JSON/UTF-8, oversized body, wrong media type or invalid fields   |
| 401                   | Missing/invalid independent bearer authentication                    |
| 405                   | Unsupported method                                                   |
| 409                   | Identity/data conflict; review the existing mapping                  |
| 503                   | Disabled creation, missing configuration or storage failure          |

## Deployment and launch gates

1. Review the feature branch and synthetic checks.
2. Create a draft PR; do not merge directly into main or force-push.
3. Prepare a Git-backed Deploy Preview with creation forced off.
4. Confirm new migration and all six function bundles, including the preserved three.
5. Configure private Production credentials and actual Coach Engine source IDs.
6. Confirm business-mode field requirements and approved staff permissions.
7. Prepare the new draft Zap and curated helper; review the initial tag addition and native handoff in the existing waiver workflow.
8. Obtain approval for one bounded synthetic test. Scope any publishing and
   temporary creation enablement explicitly. Verify the created profile in Mindbody,
   the queue's linked IDs/payload cleanup, and one profile after a duplicate.
9. Turn the test source/Zap off, restore creation=false and redeploy.
10. Remove test-only restrictions only as part of a separate approved launch.
    Record operational monitoring and recovery ownership.

Turning creation off stops acceptance and the scheduled writer after redeployment.
Already completed writes are not undone. During shutdown also turn the new source
workflow/Zap off so submissions are not mistakenly treated as delivered upstream.
Keep the existing liability workflow operating.

## Official references

- [Mindbody official SDKs, PublicAPI Python archive](https://github.com/mindbody/Mindbody-API-SDKs/tree/main/PublicAPI)
- [Mindbody developer documentation](https://developers.mindbodyonline.com/ui/documentation/public-api)
- [HighLevel Form Submitted trigger](https://help.gohighlevel.com/support/solutions/articles/155000002550)
- [HighLevel Custom Webhook](https://help.gohighlevel.com/support/solutions/articles/155000003305-workflow-action-custom-webhook)
- [Netlify Functions](https://docs.netlify.com/build/functions/get-started/)
- [Netlify Database migrations](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/)
